\set ON_ERROR_STOP on
-- Use only with a disposable local database.
\ir sales_client_baseline_review_acceptance.sql

ALTER TABLE public.departments ADD COLUMN code text NOT NULL DEFAULT 'HARDWARE';
CREATE TABLE public.sales_commercial_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), requirement_id uuid NOT NULL UNIQUE,
  quotation_reference text, currency text, quoted_amount numeric, status text,
  customer_authorized_at timestamptz, authorization_reference text, notes text
);
CREATE TABLE public.requirement_baselines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), requirement_id uuid,
  baseline_number text, revision_number integer, requirement_snapshot jsonb,
  commercial_snapshot jsonb, status text, approved_by uuid, approved_at timestamptz DEFAULT now()
);
CREATE TABLE public.sales_baseline_approval_requests (
  request_key uuid PRIMARY KEY, requested_by uuid, requirement_id uuid,
  source_revision_id uuid, master_specification_version_id uuid,
  payload_hash text, payload_canonical jsonb, baseline_id uuid
);

CREATE TABLE public.sales_commercial_record_revisions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), requirement_id uuid, snapshot jsonb);
\i :approval_functions
UPDATE public.master_specification_versions SET specification_data = jsonb_set(specification_data, '{workstreams}', '["HARDWARE"]') WHERE version_number = 1;

UPDATE public.master_specifications SET current_version = 1;
UPDATE public.customer_requirement_revisions
SET requirement_data = jsonb_set(requirement_data, '{source,applicable_workstreams}', '["HARDWARE"]');
INSERT INTO public.requirement_feasibility_reviews (
  requirement_id, department_id, reviewer_user_id, status, source_revision_id, source_revision_number,
  master_specification_version_id, master_specification_version_number, applicable_workstreams
) VALUES (
  '00000000-0000-4000-8000-000000000080', '00000000-0000-4000-8000-000000000060', '00000000-0000-4000-8000-000000000062', 'feasible',
  '00000000-0000-4000-8000-000000000081', 1, '00000000-0000-4000-8000-000000000071', 1, '["HARDWARE"]'
);
INSERT INTO public.sales_commercial_records (requirement_id, status, customer_authorized_at, authorization_reference)
VALUES ('00000000-0000-4000-8000-000000000080', 'customer_authorized', now(), 'PO-TEST');

-- Reset the fixture signature so approval can be checked before and after signing.
UPDATE public.sales_client_baseline_reviews SET signed_at = NULL, signed_by = NULL;
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000050';
DO $$
BEGIN
  PERFORM public.approve_sales_requirement_baseline(
    '00000000-0000-4000-8000-000000000080', 1, '00000000-0000-4000-8000-000000000090');
  RAISE EXCEPTION 'Unsigned approval succeeded' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'Client sign-off is required for the exact Master Specification revision' THEN RAISE; END IF;
END;
$$;

RESET ROLE;
UPDATE public.external_portal_access SET invitation_revoked_at = NULL;
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
SELECT public.sign_sales_client_baseline_review(
  current_setting('test.expected_review')::uuid, '00000000-0000-4000-8000-000000000071');

RESET ROLE;
UPDATE public.master_specifications SET current_version = 2;
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000050';
DO $$
BEGIN
  PERFORM public.approve_sales_requirement_baseline(
    '00000000-0000-4000-8000-000000000080', 1, '00000000-0000-4000-8000-000000000090');
  RAISE EXCEPTION 'Signed but superseded revision became a new baseline' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'The pinned Master Specification must still be current before baseline approval' THEN RAISE; END IF;
END;
$$;

RESET ROLE;
UPDATE public.master_specifications SET current_version = 1;
SET ROLE authenticated;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.list_sales_signed_baseline_requirements(
      '00000000-0000-4000-8000-000000000020', '00000000-0000-4000-8000-000000000071'
    ) WHERE requirement_id = '00000000-0000-4000-8000-000000000080'
      AND revision_number = 1 AND baseline_id IS NULL
  ) THEN RAISE EXCEPTION 'Signed requirement was not offered for lock'; END IF;
  BEGIN
    PERFORM public.lock_sales_signed_baseline('00000000-0000-4000-8000-000000000080', 1,
      '00000000-0000-4000-8000-000000000072', '00000000-0000-4000-8000-000000000090');
    RAISE EXCEPTION 'Wrong displayed revision was locked' USING ERRCODE = '22023';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'The requirement no longer matches the selected revision' THEN RAISE; END IF;
  END;
END;
$$;
SELECT public.lock_sales_signed_baseline(
  '00000000-0000-4000-8000-000000000080', 1,
  '00000000-0000-4000-8000-000000000071', '00000000-0000-4000-8000-000000000090') AS baseline_id \gset
SET test.baseline_id = :'baseline_id';
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.list_sales_signed_baseline_requirements(
      '00000000-0000-4000-8000-000000000020', '00000000-0000-4000-8000-000000000071'
    ) WHERE baseline_id = current_setting('test.baseline_id')::uuid
  ) THEN RAISE EXCEPTION 'Locked baseline was not returned'; END IF;
  PERFORM public.lock_sales_signed_baseline('00000000-0000-4000-8000-000000000080', 1,
    '00000000-0000-4000-8000-000000000071', '00000000-0000-4000-8000-000000000091');
  RAISE EXCEPTION 'Another key locked a second baseline' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'This requirement revision already has an approved baseline' THEN RAISE; END IF;
END;
$$;
RESET ROLE;
UPDATE public.master_specifications SET current_version = 2;
SET ROLE authenticated;
DO $$
BEGIN
  IF public.approve_sales_requirement_baseline(
    '00000000-0000-4000-8000-000000000080', 1, '00000000-0000-4000-8000-000000000090'
  ) IS DISTINCT FROM current_setting('test.baseline_id')::uuid THEN
    RAISE EXCEPTION 'Retry did not return the original approved baseline';
  END IF;
END;
$$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT count(*) FROM public.requirement_baselines) <> 1 OR NOT EXISTS (
    SELECT 1 FROM public.requirement_baselines baseline
    JOIN public.activity_log audit ON audit.entity_id = baseline.id AND audit.action = 'approved'
    WHERE baseline.id = current_setting('test.baseline_id')::uuid
      AND baseline.requirement_snapshot #>> '{client_signoff,review_id}' = current_setting('test.expected_review')
      AND audit.after_data->'client_signoff' = baseline.requirement_snapshot->'client_signoff'
  ) THEN RAISE EXCEPTION 'Sign-off was not retained in the baseline and audit'; END IF;
END;
$$;
INSERT INTO public.sales_commercial_record_revisions (requirement_id, snapshot)
SELECT requirement_id, (commercial_snapshot - 'id') ||
  jsonb_build_object('commercial_record_id', commercial_snapshot->'id')
FROM public.requirement_baselines;

SET ROLE authenticated;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.read_sales_requirement_baseline_approval_receipt(
      '00000000-0000-4000-8000-000000000080', 1,
      '00000000-0000-4000-8000-000000000081', '00000000-0000-4000-8000-000000000071',
      '00000000-0000-4000-8000-000000000090'
    ) WHERE baseline_id = current_setting('test.baseline_id')::uuid
  ) THEN RAISE EXCEPTION 'Historical signed baseline receipt was not confirmed'; END IF;
END;
$$;
RESET ROLE;
SELECT 'Signed baseline approval acceptance passed' AS result;
