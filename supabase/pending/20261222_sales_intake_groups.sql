-- Pending installation. Organization default for new Sales intake only.
BEGIN;
CREATE TABLE public.sales_intake_revisions (
  revision integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  base_revision integer NOT NULL,
  group_ids integer[] NOT NULL,
  rationale text NOT NULL,
  author_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewer_id uuid,
  reviewed_at timestamptz,
  publisher_id uuid,
  published_at timestamptz,
  CHECK (author_id <> reviewer_id),
  CHECK (published_at IS NULL OR reviewed_at IS NOT NULL)
);
ALTER TABLE public.sales_intake_revisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sales_intake_revisions FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.sales_intake_settings(
  p_action text, p_revision integer DEFAULT NULL,
  p_groups integer[] DEFAULT NULL, p_reason text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := auth.uid();
  current_rev integer;
  item public.sales_intake_revisions;
BEGIN
  IF actor IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.employees WHERE user_id = actor AND employment_status = 'ACTIVE'
  ) THEN RAISE EXCEPTION 'Active employee required'; END IF;
  IF p_action = 'effective' AND (coalesce(public.has_permission(actor,'sales.view'),false)
      OR coalesce(public.has_role(actor,'admin'),false)) THEN
    RETURN coalesce((SELECT jsonb_build_object('revision',revision,'groups',group_ids)
      FROM public.sales_intake_revisions WHERE published_at IS NOT NULL
      ORDER BY revision DESC LIMIT 1), '{"revision":0,"groups":[1,2,3,4,5,6,7]}'::jsonb);
  END IF;
  IF NOT coalesce(public.has_role(actor,'admin'),false) THEN
    RAISE EXCEPTION 'Administrator required';
  END IF;
  IF p_action = 'history' THEN
    RETURN coalesce((SELECT jsonb_agg(r ORDER BY revision DESC)
      FROM public.sales_intake_revisions r),'[]'::jsonb);
  END IF;
  LOCK TABLE public.sales_intake_revisions IN SHARE ROW EXCLUSIVE MODE;
  SELECT coalesce(max(revision),0) INTO current_rev FROM public.sales_intake_revisions WHERE published_at IS NOT NULL;
  IF p_action = 'draft' THEN
    IF p_revision IS DISTINCT FROM current_rev THEN RAISE EXCEPTION 'Refresh the effective revision'; END IF;
    IF coalesce(cardinality(p_groups),0) NOT BETWEEN 1 AND 7
      OR p_groups IS DISTINCT FROM ARRAY(SELECT DISTINCT n FROM unnest(p_groups) n WHERE n BETWEEN 1 AND 7 ORDER BY n)
      OR coalesce(length(btrim(p_reason)),0) NOT BETWEEN 1 AND 1000
    THEN RAISE EXCEPTION 'Select valid ordered groups and provide a reason'; END IF;
    INSERT INTO public.sales_intake_revisions(base_revision, group_ids, rationale, author_id)
      VALUES(current_rev,p_groups,btrim(p_reason),actor) RETURNING * INTO item;
  ELSE
    SELECT * INTO item FROM public.sales_intake_revisions WHERE revision=p_revision;
    IF NOT FOUND OR item.base_revision <> current_rev OR item.published_at IS NOT NULL THEN
      RAISE EXCEPTION 'Missing or stale revision';
    END IF;
    IF p_action = 'approve' AND item.author_id <> actor AND item.reviewer_id IS NULL THEN
      UPDATE public.sales_intake_revisions SET reviewer_id=actor, reviewed_at=now()
        WHERE revision=p_revision RETURNING * INTO item;
    ELSIF p_action = 'publish' AND item.reviewer_id IS NOT NULL THEN
      UPDATE public.sales_intake_revisions SET publisher_id=actor, published_at=now()
        WHERE revision=p_revision RETURNING * INTO item;
    ELSE RAISE EXCEPTION 'Independent approval required or invalid transition'; END IF;
  END IF;
  RETURN to_jsonb(item);
END $$;
REVOKE ALL ON FUNCTION public.sales_intake_settings(text,integer,integer[],text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sales_intake_settings(text,integer,integer[],text) TO authenticated;
COMMIT;
