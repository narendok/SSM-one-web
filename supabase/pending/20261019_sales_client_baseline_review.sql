-- Controlled, pre-project PRS and DVP review. Activate only with the calling
-- workflow and acceptance checks. Commercial and internal approval remain separate.
BEGIN;

CREATE TABLE public.sales_client_baseline_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  specification_version_id uuid NOT NULL REFERENCES public.master_specification_versions(id),
  opportunity_id uuid NOT NULL REFERENCES public.sales_opportunities(id),
  customer_id uuid NOT NULL REFERENCES public.customers(id),
  contact_id uuid NOT NULL REFERENCES public.external_contacts(id),
  recipient_user_id uuid NOT NULL,
  specification_reference text NOT NULL,
  review_scope jsonb NOT NULL CHECK (jsonb_typeof(review_scope) = 'object'),
  discussions jsonb NOT NULL DEFAULT '[]'::jsonb,
  issued_by uuid NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  signed_by uuid,
  signed_at timestamptz,
  UNIQUE (specification_version_id, contact_id, recipient_user_id),
  CHECK ((signed_by IS NULL) = (signed_at IS NULL)),
  CHECK (signed_by IS NULL OR signed_by = recipient_user_id)
);

ALTER TABLE public.sales_client_baseline_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sales_client_baseline_reviews FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.lock_sales_baseline_client_access(
  p_contact uuid, p_user uuid, p_opportunity uuid, p_customer uuid
) RETURNS boolean LANGUAGE sql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.external_contacts contact
    JOIN public.external_parties party ON party.id = contact.external_party_id
    JOIN public.external_portal_access access ON access.external_contact_id = contact.id
    WHERE contact.id = p_contact AND contact.user_id = p_user
      AND contact.active AND contact.portal_enabled
      AND party.active AND party.customer_id = p_customer
      AND access.portal_type = 'CLIENT_REQUIREMENTS'
      AND access.is_active AND access.deactivated_at IS NULL
      AND access.invitation_revoked_at IS NULL
      AND (access.expires_at IS NULL OR access.expires_at > clock_timestamp())
      AND access.access_scope->'opportunityIds' @> jsonb_build_array(p_opportunity::text)
      AND access.access_scope->'customerIds' @> jsonb_build_array(p_customer::text)
    FOR SHARE OF contact, party, access
  )
$$;
REVOKE ALL ON FUNCTION public.lock_sales_baseline_client_access(uuid, uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.issue_sales_client_baseline_review(p_version uuid, p_contact uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_source record;
  v_user uuid;
  v_review uuid;
BEGIN
  IF v_actor IS NULL OR NOT COALESCE(public.has_permission(v_actor, 'sales.manage'), false) THEN
    RAISE EXCEPTION 'Sales management permission is required';
  END IF;

  SELECT specification.opportunity_id, specification.customer_id,
    specification.specification_number, version.version_number, version.specification_data
  INTO v_source
  FROM public.master_specifications specification
  JOIN public.master_specification_versions version ON version.specification_id = specification.id
  JOIN public.sales_opportunities opportunity
    ON opportunity.id = specification.opportunity_id AND opportunity.customer_id = specification.customer_id
  WHERE version.id = p_version AND version.version_number = specification.current_version
    AND specification.status NOT IN ('archived', 'superseded')
  FOR SHARE OF specification, opportunity, version;
  IF NOT FOUND THEN RAISE EXCEPTION 'The current specification revision is unavailable'; END IF;

  SELECT user_id INTO v_user FROM public.external_contacts WHERE id = p_contact;
  IF v_user IS NULL OR v_actor = v_user OR NOT public.lock_sales_baseline_client_access(
    p_contact, v_user, v_source.opportunity_id, v_source.customer_id
  ) THEN
    RAISE EXCEPTION 'Select an authorized client contact for this opportunity';
  END IF;

  IF jsonb_typeof(v_source.specification_data) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'The specification revision has no review scope';
  END IF;

  INSERT INTO public.sales_client_baseline_reviews (
    specification_version_id, opportunity_id, customer_id, contact_id, recipient_user_id,
    specification_reference, review_scope, issued_by
  ) VALUES (
    p_version, v_source.opportunity_id, v_source.customer_id, p_contact, v_user,
    format('%s · revision %s', v_source.specification_number, v_source.version_number),
    jsonb_build_object(
      'requirementSummary', v_source.specification_data->>'requirementSummary',
      'developmentScope', v_source.specification_data->>'developmentScope',
      'powerAndUnits', v_source.specification_data->>'powerAndUnits',
      'interfaces', v_source.specification_data->>'interfaces',
      'connectivityAndGnss', v_source.specification_data->>'connectivityAndGnss',
      'environmentAndIp', v_source.specification_data->>'environmentAndIp',
      'requestedStandards', v_source.specification_data->>'requestedStandards',
      'exclusions', v_source.specification_data->>'exclusions',
      'guidedParameters', (
        SELECT COALESCE(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
          'id', row.value->>'id', 'value', row.value->>'value',
          'question', CASE WHEN jsonb_typeof(row.value->'question') = 'string'
            AND length(row.value->>'question') BETWEEN 1 AND 500 THEN row.value->>'question' END,
          'unit', CASE WHEN jsonb_typeof(row.value->'unit') = 'string'
            AND length(row.value->>'unit') BETWEEN 1 AND 100 THEN row.value->>'unit' END
        )) ORDER BY row.ordinality), '[]'::jsonb)
        FROM jsonb_array_elements(
          CASE WHEN jsonb_typeof(v_source.specification_data->'guidedParameters') = 'array'
            THEN v_source.specification_data->'guidedParameters' ELSE '[]'::jsonb END
        ) WITH ORDINALITY AS row(value, ordinality)
        WHERE jsonb_typeof(row.value->'id') = 'string'
          AND jsonb_typeof(row.value->'value') = 'string'
      )
    ),
    v_actor
  )
  ON CONFLICT (specification_version_id, contact_id, recipient_user_id) DO NOTHING
  RETURNING id INTO v_review;
  IF v_review IS NULL THEN
    SELECT id INTO v_review FROM public.sales_client_baseline_reviews
    WHERE specification_version_id = p_version AND contact_id = p_contact AND recipient_user_id = v_user;
  END IF;
  RETURN v_review;
END;
$$;

CREATE FUNCTION public.read_sales_client_baseline_reviews()
RETURNS TABLE(id uuid, specification_version_id uuid, specification_reference text,
  review_scope jsonb, issued_at timestamptz, signed_at timestamptz, discussions jsonb)
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT review.id, review.specification_version_id, review.specification_reference,
    review.review_scope, review.issued_at, review.signed_at, review.discussions
  FROM public.sales_client_baseline_reviews review
  WHERE review.recipient_user_id = auth.uid() AND public.lock_sales_baseline_client_access(
    review.contact_id, auth.uid(), review.opportunity_id, review.customer_id
  )
  ORDER BY review.issued_at DESC
$$;

-- Only the assigned client can raise or resolve a question. Keep the issued snapshot immutable.
CREATE FUNCTION public.discuss_sales_baseline(p_review uuid, p_expected_version uuid,
  p_key uuid, p_parameter text, p_note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  r public.sales_client_baseline_reviews%ROWTYPE;
  existing jsonb;
BEGIN
  SELECT * INTO r FROM public.sales_client_baseline_reviews
    WHERE id = p_review AND specification_version_id = p_expected_version
      AND recipient_user_id = auth.uid() FOR UPDATE;
  IF NOT FOUND OR r.signed_at IS NOT NULL OR p_key IS NULL OR
    public.lock_sales_baseline_client_access(r.contact_id, auth.uid(), r.opportunity_id, r.customer_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'Review unavailable';
  END IF;
  SELECT item INTO existing FROM jsonb_array_elements(r.discussions) item WHERE item->>'id' = p_key::text;
  IF p_note IS NULL THEN
    IF existing IS NULL OR existing->>'parameter' IS DISTINCT FROM p_parameter THEN
      RAISE EXCEPTION 'Question unavailable';
    END IF;
    IF existing->>'resolvedAt' IS NOT NULL THEN RETURN r.discussions; END IF;
    SELECT jsonb_agg(CASE WHEN item = existing THEN item || jsonb_build_object('resolvedAt',clock_timestamp())
      ELSE item END ORDER BY pos) INTO r.discussions FROM jsonb_array_elements(r.discussions) WITH ORDINALITY a(item,pos);
  ELSE
    IF length(trim(p_note)) NOT BETWEEN 1 AND 1000 OR p_note !~ '[^[:space:]]' OR
      (SELECT count(*) FROM jsonb_array_elements(r.review_scope->'guidedParameters') param
       WHERE param->>'id' = p_parameter) <> 1 THEN RAISE EXCEPTION 'Invalid question'; END IF;
    IF existing IS NOT NULL THEN
      IF existing->>'parameter' = p_parameter AND existing->>'note' = trim(p_note) THEN RETURN r.discussions; END IF;
      RAISE EXCEPTION 'Question key already used';
    END IF;
    IF EXISTS (SELECT FROM jsonb_array_elements(r.discussions) q
      WHERE q->>'parameter' = p_parameter AND q->>'resolvedAt' IS NULL) THEN
      RAISE EXCEPTION 'Question already open';
    END IF;
    r.discussions := r.discussions || jsonb_build_array(jsonb_build_object('id',p_key,'parameter',p_parameter,
      'note',trim(p_note),'askedAt',clock_timestamp(),'resolvedAt',NULL));
  END IF;
  UPDATE public.sales_client_baseline_reviews SET discussions = r.discussions WHERE id = r.id;
  RETURN r.discussions;
END;
$$;
REVOKE ALL ON FUNCTION public.discuss_sales_baseline(uuid,uuid,uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.discuss_sales_baseline(uuid,uuid,uuid,text,text) TO authenticated;

-- Keep staff identity internal. The client sees only the reply and time on their own question.
CREATE TABLE public.sales_baseline_reply_authors (
  review_id uuid NOT NULL REFERENCES public.sales_client_baseline_reviews(id),
  question_id uuid NOT NULL,
  actor_id uuid NOT NULL,
  PRIMARY KEY (review_id, question_id)
);
ALTER TABLE public.sales_baseline_reply_authors ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sales_baseline_reply_authors FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.reply_sales_baseline(p_review uuid, p_expected_version uuid, p_question uuid, p_reply text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  r public.sales_client_baseline_reviews%ROWTYPE;
  q jsonb;
BEGIN
  IF auth.uid() IS NULL OR public.has_permission(auth.uid(), 'sales.manage') IS NOT TRUE THEN
    RAISE EXCEPTION 'Sales management permission is required';
  END IF;
  SELECT * INTO r FROM public.sales_client_baseline_reviews
    WHERE id = p_review AND specification_version_id = p_expected_version
      AND recipient_user_id <> auth.uid() FOR UPDATE;
  IF NOT FOUND OR r.signed_at IS NOT NULL OR
    public.lock_sales_baseline_client_access(r.contact_id,r.recipient_user_id,r.opportunity_id,r.customer_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'Review unavailable';
  END IF;
  SELECT item INTO q FROM jsonb_array_elements(r.discussions) item WHERE item->>'id' = p_question::text;
  IF q IS NULL OR q->>'resolvedAt' IS NOT NULL OR p_reply IS NULL OR
    length(trim(p_reply)) NOT BETWEEN 1 AND 1000 OR p_reply !~ '[^[:space:]]' THEN
    RAISE EXCEPTION 'Open question and reply required';
  END IF;
  IF q->>'reply' IS NOT NULL THEN
    IF q->>'reply' = trim(p_reply) THEN RETURN r.discussions; END IF;
    RAISE EXCEPTION 'Question already answered';
  END IF;
  INSERT INTO public.sales_baseline_reply_authors VALUES (r.id,p_question,auth.uid());
  SELECT jsonb_agg(CASE WHEN item = q THEN item || jsonb_build_object('reply',trim(p_reply),'repliedAt',clock_timestamp())
    ELSE item END ORDER BY pos) INTO r.discussions FROM jsonb_array_elements(r.discussions) WITH ORDINALITY a(item,pos);
  UPDATE public.sales_client_baseline_reviews SET discussions = r.discussions WHERE id = r.id;
  RETURN r.discussions;
END;
$$;
REVOKE ALL ON FUNCTION public.reply_sales_baseline(uuid,uuid,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reply_sales_baseline(uuid,uuid,uuid,text) TO authenticated;

CREATE FUNCTION public.sign_sales_client_baseline_review(p_review uuid, p_expected_version uuid)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_review public.sales_client_baseline_reviews%ROWTYPE;
BEGIN
  SELECT * INTO v_review FROM public.sales_client_baseline_reviews
  WHERE id = p_review AND specification_version_id = p_expected_version
    AND recipient_user_id = v_actor
  FOR UPDATE;
  IF NOT FOUND OR NOT public.lock_sales_baseline_client_access(
    v_review.contact_id, v_actor, v_review.opportunity_id, v_review.customer_id
  ) THEN
    RAISE EXCEPTION 'This client review or revision is unavailable';
  END IF;
  IF EXISTS (SELECT FROM jsonb_array_elements(v_review.discussions) q WHERE q->>'resolvedAt' IS NULL) THEN
    RAISE EXCEPTION 'Resolve questions before signing';
  END IF;
  IF v_review.signed_at IS NULL THEN
    UPDATE public.sales_client_baseline_reviews SET signed_by = v_actor, signed_at = clock_timestamp()
    WHERE id = v_review.id RETURNING signed_at INTO v_review.signed_at;
  END IF;
  RETURN v_review.signed_at;
END;
$$;

CREATE FUNCTION public.list_sales_baseline_review_recipients(p_version uuid)
RETURNS TABLE(id uuid, name text, email text)
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT contact.id, contact.full_name, contact.email
  FROM public.master_specification_versions version
  JOIN public.master_specifications specification ON specification.id = version.specification_id
  JOIN public.external_parties party ON party.customer_id = specification.customer_id AND party.active
  JOIN public.external_contacts contact ON contact.external_party_id = party.id
  WHERE version.id = p_version AND version.version_number = specification.current_version
    AND specification.status NOT IN ('archived', 'superseded')
    AND public.has_permission(auth.uid(), 'sales.manage')
    AND contact.user_id IS NOT NULL AND contact.user_id <> auth.uid()
    AND public.lock_sales_baseline_client_access(
      contact.id, contact.user_id, specification.opportunity_id, specification.customer_id
    )
  ORDER BY contact.full_name, contact.id
$$;
CREATE FUNCTION public.read_sales_baseline_review_status(p_version uuid)
RETURNS TABLE(id uuid, contact_id uuid, contact_name text, issued_at timestamptz, signed_at timestamptz, discussions jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT review.id, review.contact_id, contact.full_name, review.issued_at, review.signed_at, review.discussions
  FROM public.sales_client_baseline_reviews review
  JOIN public.external_contacts contact ON contact.id = review.contact_id
  WHERE review.specification_version_id = p_version AND public.has_permission(auth.uid(), 'sales.manage')
  ORDER BY review.issued_at DESC
$$;
REVOKE ALL ON FUNCTION public.issue_sales_client_baseline_review(uuid, uuid),
  public.list_sales_baseline_review_recipients(uuid),
  public.read_sales_baseline_review_status(uuid),
  public.read_sales_client_baseline_reviews(),
  public.sign_sales_client_baseline_review(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.issue_sales_client_baseline_review(uuid, uuid),
  public.list_sales_baseline_review_recipients(uuid),
  public.read_sales_baseline_review_status(uuid),
  public.read_sales_client_baseline_reviews(),
  public.sign_sales_client_baseline_review(uuid, uuid) TO authenticated;

COMMIT;
