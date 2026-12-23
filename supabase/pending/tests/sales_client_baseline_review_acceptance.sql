\set ON_ERROR_STOP on
-- Run against a fresh disposable database only.
\ir client_requirement_intake_local_fixture.sql

ALTER TABLE public.master_specifications
  ADD COLUMN specification_number text NOT NULL DEFAULT 'MASTER-TEST',
  ADD COLUMN status text NOT NULL DEFAULT 'draft';
ALTER TABLE public.external_contacts ADD COLUMN full_name text NOT NULL DEFAULT 'Synthetic Client', ADD COLUMN email text NOT NULL DEFAULT 'synthetic@example.test';
UPDATE public.master_specification_versions
SET specification_data = '{"requirementSummary":"12 V supply","guidedParameters":[{"id":"INT-0001","value":"12 V","private":"hidden"},{"id":"INT-0047","value":"24","question":"Voltage?","unit":"V","private":"hidden"}],"volumes":"Internal forecast","schedule":"Internal timing","internalNote":"hidden"}'
WHERE version_number = 1;

\ir ../20261019_sales_client_baseline_review.sql

SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000050';
DO $$
BEGIN
  IF (SELECT count(*) FROM public.list_sales_baseline_review_recipients('00000000-0000-4000-8000-000000000071')) <> 2 THEN RAISE EXCEPTION 'Wrong recipient scope'; END IF;
  PERFORM public.issue_sales_client_baseline_review('00000000-0000-4000-8000-000000000071', '00000000-0000-4000-8000-000000000042');
  RAISE EXCEPTION 'Wrong customer was accepted' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'Select an authorized client contact for this opportunity' THEN RAISE; END IF;
END;
$$;
SELECT public.issue_sales_client_baseline_review('00000000-0000-4000-8000-000000000071', '00000000-0000-4000-8000-000000000040') AS review_id \gset
SET test.expected_review = :'review_id';
DO $$
BEGIN
  IF public.issue_sales_client_baseline_review('00000000-0000-4000-8000-000000000071', '00000000-0000-4000-8000-000000000040') <> current_setting('test.expected_review')::uuid THEN
    RAISE EXCEPTION 'Issuing the same revision did not return the existing review';
  END IF;
END;
$$;

RESET ROLE;
UPDATE public.master_specifications SET current_version = 2;
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.read_sales_client_baseline_reviews()) THEN
    RAISE EXCEPTION 'Another contact at this customer can see the review';
  END IF;
  BEGIN
    PERFORM public.sign_sales_client_baseline_review(current_setting('test.expected_review')::uuid, '00000000-0000-4000-8000-000000000071');
    RAISE EXCEPTION 'Another contact signed the review' USING ERRCODE = '22023';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'This client review or revision is unavailable' THEN RAISE; END IF;
  END;
END;
$$;

SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
DO $$
DECLARE
  v_review record;
  v_signed_at timestamptz;
BEGIN
  SELECT * INTO STRICT v_review FROM public.read_sales_client_baseline_reviews();
  IF v_review.specification_reference <> 'MASTER-TEST · revision 1'
    OR v_review.review_scope->'guidedParameters' <> '[{"id":"INT-0001","value":"12 V"},{"id":"INT-0047","value":"24","question":"Voltage?","unit":"V"}]'::jsonb
    OR v_review.review_scope ?| ARRAY['internalNote','volumes','schedule'] THEN
    RAISE EXCEPTION 'Incorrect frozen scope or private notes exposed';
  END IF;

  BEGIN
    PERFORM public.sign_sales_client_baseline_review(v_review.id, '00000000-0000-4000-8000-000000000072');
    RAISE EXCEPTION 'A different revision could be signed' USING ERRCODE = '22023';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'This client review or revision is unavailable' THEN RAISE; END IF;
  END;

  BEGIN
    PERFORM public.discuss_sales_baseline(v_review.id,v_review.specification_version_id,gen_random_uuid(),'INT-0999','Invalid');
    RAISE EXCEPTION 'Unknown row accepted' USING ERRCODE = '22023';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Invalid question' THEN RAISE; END IF; END;
  PERFORM public.discuss_sales_baseline(v_review.id,v_review.specification_version_id,v_review.id,'INT-0047','Confirm voltage');
  PERFORM public.discuss_sales_baseline(v_review.id,v_review.specification_version_id,v_review.id,'INT-0047','Confirm voltage');
  IF (SELECT jsonb_array_length(discussions) FROM public.read_sales_client_baseline_reviews()) IS DISTINCT FROM 1
    THEN RAISE EXCEPTION 'Question replay failed'; END IF;
  BEGIN
    PERFORM public.sign_sales_client_baseline_review(v_review.id,v_review.specification_version_id);
    RAISE EXCEPTION 'Open question signed' USING ERRCODE = '22023';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Resolve questions before signing' THEN RAISE; END IF; END;
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000050',true);
  IF NOT EXISTS (SELECT FROM public.read_sales_baseline_review_status(v_review.specification_version_id)
    WHERE id=v_review.id AND discussions->0->>'note'='Confirm voltage') THEN RAISE EXCEPTION 'Sales cannot read question'; END IF;
  BEGIN
    PERFORM public.discuss_sales_baseline(v_review.id,v_review.specification_version_id,v_review.id,'INT-0047',NULL);
    RAISE EXCEPTION 'Sales resolved client question' USING ERRCODE = '22023';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Review unavailable' THEN RAISE; END IF; END;
  PERFORM public.reply_sales_baseline(v_review.id,v_review.specification_version_id,v_review.id,'24 V nominal');
  PERFORM public.reply_sales_baseline(v_review.id,v_review.specification_version_id,v_review.id,'24 V nominal');
  BEGIN
    PERFORM public.reply_sales_baseline(v_review.id,v_review.specification_version_id,v_review.id,'Overwrite');
    RAISE EXCEPTION 'Reply overwritten' USING ERRCODE = '22023';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Question already answered' THEN RAISE; END IF; END;
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
  IF NOT EXISTS (SELECT FROM public.read_sales_client_baseline_reviews()
    WHERE discussions->0->>'reply'='24 V nominal' AND discussions->0->>'resolvedAt' IS NULL)
    THEN RAISE EXCEPTION 'Missing reply or auto-resolution'; END IF;
  BEGIN
    PERFORM public.reply_sales_baseline(v_review.id,v_review.specification_version_id,v_review.id,'Client reply');
    RAISE EXCEPTION 'Client impersonated Sales' USING ERRCODE = '22023';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Sales management permission is required' THEN RAISE; END IF; END;
  PERFORM public.discuss_sales_baseline(v_review.id,v_review.specification_version_id,v_review.id,'INT-0047',NULL);
  IF (SELECT discussions->0->>'resolvedAt' FROM public.read_sales_client_baseline_reviews()) IS NULL
    THEN RAISE EXCEPTION 'Resolution lost'; END IF;
  v_signed_at := public.sign_sales_client_baseline_review(v_review.id, v_review.specification_version_id);
  IF v_signed_at IS NULL OR v_signed_at IS DISTINCT FROM
    public.sign_sales_client_baseline_review(v_review.id, v_review.specification_version_id)
    OR v_signed_at IS DISTINCT FROM (SELECT signed_at FROM public.read_sales_client_baseline_reviews()) THEN
    RAISE EXCEPTION 'The exact-revision sign-off was not recorded and replayable';
  END IF;

  IF EXISTS (SELECT 1 FROM public.list_sales_baseline_review_recipients(v_review.specification_version_id)) OR EXISTS (SELECT 1 FROM public.read_sales_baseline_review_status(v_review.specification_version_id)) THEN
    RAISE EXCEPTION 'Client can read Sales status register';
  END IF;

  IF has_table_privilege('authenticated', 'public.sales_client_baseline_reviews', 'UPDATE')
    OR has_table_privilege('authenticated', 'public.sales_client_baseline_reviews', 'SELECT')
    OR has_function_privilege('anon', 'public.read_sales_client_baseline_reviews()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Direct access or anonymous access was granted';
  END IF;
END;
$$;

RESET ROLE;
UPDATE public.external_portal_access SET invitation_revoked_at = now()
WHERE external_contact_id = '00000000-0000-4000-8000-000000000040';
SET ROLE authenticated;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.read_sales_client_baseline_reviews()) THEN
    RAISE EXCEPTION 'Revoked client can still read the review';
  END IF;
  BEGIN
    PERFORM public.sign_sales_client_baseline_review(current_setting('test.expected_review')::uuid, '00000000-0000-4000-8000-000000000071');
    RAISE EXCEPTION 'Revoked client could sign' USING ERRCODE = '22023';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'This client review or revision is unavailable' THEN RAISE; END IF;
  END;
END;
$$;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000050';
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.read_sales_baseline_review_status('00000000-0000-4000-8000-000000000071')
    WHERE id = current_setting('test.expected_review')::uuid AND signed_at IS NOT NULL
  ) OR EXISTS (
    SELECT 1 FROM public.read_sales_baseline_review_status('00000000-0000-4000-8000-000000000072')
  ) THEN
    RAISE EXCEPTION 'Sales readback did not confirm the exact signed revision';
  END IF;
END;
$$;
RESET ROLE;
SELECT 'Client baseline sign-off acceptance passed' AS result;
