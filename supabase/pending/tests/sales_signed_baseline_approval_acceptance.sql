\set ON_ERROR_STOP on
-- Use only with a disposable local database.
\ir sales_client_baseline_review_acceptance.sql

ALTER TABLE public.departments ADD COLUMN code text NOT NULL DEFAULT 'HARDWARE';
CREATE TABLE public.sales_commercial_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), requirement_id uuid NOT NULL UNIQUE,
  quotation_reference text, currency text, quoted_amount numeric, status text,
  customer_authorized_at timestamptz, authorization_reference text, notes text, created_by uuid,
  revision_number integer NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now()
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

CREATE TABLE public.sales_commercial_record_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), commercial_record_id uuid, requirement_id uuid,
  revision_number integer, snapshot jsonb, created_by uuid
);
CREATE TABLE public.sales_commercial_save_requests (
  request_key uuid PRIMARY KEY, requested_by uuid, requirement_id uuid, expected_revision_number integer,
  payload_hash text, payload_canonical jsonb, commercial_record_id uuid
);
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
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000050';
DO $$
DECLARE
  v_requirement uuid := '00000000-0000-4000-8000-000000000080';
  v_key uuid := '00000000-0000-4000-8000-000000000099';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.read_sales_commercial_editor(v_requirement) WHERE revision_number = 0) THEN
    RAISE EXCEPTION 'New commercial editor has no starting revision';
  END IF;
  PERFORM public.save_sales_commercial_record(v_requirement, 0, 'QT-TEST', 'INR', 4200,
    'customer_authorized', 'PO-TEST', NULL, v_key);
  IF NOT EXISTS (SELECT 1 FROM public.read_sales_commercial_save_receipt(v_requirement, 0, v_key)
    WHERE commercial_revision_number = 1 AND audit_id IS NOT NULL)
    OR NOT EXISTS (SELECT 1 FROM public.read_sales_commercial_editor(v_requirement)
      WHERE revision_number = 1 AND authorization_reference = 'PO-TEST') THEN
    RAISE EXCEPTION 'Commercial revision or save receipt could not be read back';
  END IF;
END;
$$;
RESET ROLE;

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
      AND revision_number = 1 AND baseline_id IS NULL AND cardinality(blockers) = 0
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
RESET ROLE;
-- Legacy conditional verdicts without details must still block signing.
UPDATE public.requirement_feasibility_reviews
SET status = 'feasible_with_conditions', assumptions = NULL, risks = NULL;
SET ROLE authenticated;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.list_sales_signed_baseline_requirements(
      '00000000-0000-4000-8000-000000000020', '00000000-0000-4000-8000-000000000071'
    ) WHERE 'HARDWARE: review conditions or risks still need resolution.' = ANY(blockers)
  ) THEN RAISE EXCEPTION 'Open condition did not appear in readiness'; END IF;
  PERFORM public.lock_sales_signed_baseline('00000000-0000-4000-8000-000000000080', 1,
    '00000000-0000-4000-8000-000000000071', '00000000-0000-4000-8000-000000000090');
  RAISE EXCEPTION 'Open condition did not block approval' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'Pinned feasibility reviews contain unresolved conditions or risks' THEN RAISE; END IF;
END;
$$;
RESET ROLE;
UPDATE public.requirement_feasibility_reviews
SET status = 'feasible_with_conditions', assumptions = 'Verify bench range', risks = 'Thermal limit needs evidence';
SET ROLE authenticated;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.list_sales_signed_baseline_requirements(
      '00000000-0000-4000-8000-000000000020', '00000000-0000-4000-8000-000000000071'
    ) WHERE 'HARDWARE: review conditions or risks still need resolution.' = ANY(blockers)
  ) THEN RAISE EXCEPTION 'Open condition did not appear in readiness'; END IF;
  PERFORM public.lock_sales_signed_baseline('00000000-0000-4000-8000-000000000080', 1,
    '00000000-0000-4000-8000-000000000071', '00000000-0000-4000-8000-000000000090');
  RAISE EXCEPTION 'Open condition did not block approval' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'Pinned feasibility reviews contain unresolved conditions or risks' THEN RAISE; END IF;
END;
$$;
RESET ROLE;
SELECT id AS condition_review FROM public.requirement_feasibility_reviews \gset
SET test.condition_review = :'condition_review';
SET ROLE authenticated;
DO $$
BEGIN
  PERFORM public.resolve_sales_feasibility_conditions(current_setting('test.condition_review')::uuid,
    '00000000-0000-4000-8000-000000000081', '00000000-0000-4000-8000-000000000071', 'Bench and thermal evidence verified.');
  RAISE EXCEPTION 'Unassigned caller resolved a review' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'Engineering review authority is required' THEN RAISE; END IF;
END;
$$;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000062';
SELECT public.resolve_sales_feasibility_conditions(current_setting('test.condition_review')::uuid,
  '00000000-0000-4000-8000-000000000081', '00000000-0000-4000-8000-000000000071', 'Bench and thermal evidence verified.');
SELECT public.resolve_sales_feasibility_conditions(current_setting('test.condition_review')::uuid,
  '00000000-0000-4000-8000-000000000081', '00000000-0000-4000-8000-000000000071', 'Bench and thermal evidence verified.');
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000050';
-- Another recipient has already signed. An open clarification must still stop the lock.
SELECT set_config('test.second_review',public.issue_sales_client_baseline_review('00000000-0000-4000-8000-000000000071','00000000-0000-4000-8000-000000000041')::text,false);
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
SELECT public.discuss_sales_baseline(current_setting('test.second_review')::uuid,
  '00000000-0000-4000-8000-000000000071',current_setting('test.second_review')::uuid,'INT-0047','Check voltage');
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000050';
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT FROM public.list_sales_signed_baseline_requirements(
      '00000000-0000-4000-8000-000000000020','00000000-0000-4000-8000-000000000071')
    WHERE 'Resolve all open client questions on this revision before baseline lock' = ANY(blockers)
  ) THEN RAISE EXCEPTION 'Open clarification absent from readiness'; END IF;
  BEGIN
    PERFORM public.lock_sales_signed_baseline('00000000-0000-4000-8000-000000000080',1,
      '00000000-0000-4000-8000-000000000071','00000000-0000-4000-8000-000000000090');
    RAISE EXCEPTION 'Lock ignored second recipient' USING ERRCODE='22023';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Resolve all open client questions on this revision before baseline lock' THEN RAISE; END IF;
  END;
END;
$$;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
SELECT public.discuss_sales_baseline(current_setting('test.second_review')::uuid,
  '00000000-0000-4000-8000-000000000071',current_setting('test.second_review')::uuid,'INT-0047',NULL);
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000050';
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
      AND baseline.requirement_snapshot #>> '{feasibility_resolutions,0,resolution}' = 'Bench and thermal evidence verified.'
      AND baseline.requirement_snapshot #>> '{feasibility_resolutions,0,assumptions}' = 'Verify bench range'
  ) THEN RAISE EXCEPTION 'Sign-off was not retained in the baseline and audit'; END IF;
END;
$$;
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
