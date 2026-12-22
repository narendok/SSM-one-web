-- Disposable client_requirement_intake_local_fixture only, after installing the
-- review list with a fixture department name and condition resolution table.
BEGIN;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000062', true);
INSERT INTO public.requirement_feasibility_reviews
(requirement_id,department_id,reviewer_user_id,status,findings,source_revision_id,
 source_revision_number,master_specification_version_id,master_specification_version_number,applicable_workstreams)
VALUES ('00000000-0000-4000-8000-000000000080','00000000-0000-4000-8000-000000000060',
 auth.uid(),'pending','private','00000000-0000-4000-8000-000000000081',1,
 '00000000-0000-4000-8000-000000000071',1,'["HARDWARE"]'::jsonb);
DO $audit$
BEGIN
  UPDATE public.master_specifications SET current_version=1;
  IF NOT EXISTS (SELECT FROM public.list_my_sales_feasibility_reviews()
    WHERE source_current AND findings='private') THEN RAISE EXCEPTION 'current review missing'; END IF;
  UPDATE public.master_specifications SET current_version=2;
  IF NOT EXISTS (SELECT FROM public.list_my_sales_feasibility_reviews()
    WHERE NOT source_current AND specification_version_number=1 AND findings IS NULL
      AND requirement_title='Earlier assignment') THEN RAISE EXCEPTION 'history not masked'; END IF;
  UPDATE public.employees SET employment_status='EXITED';
  IF EXISTS (SELECT FROM public.list_my_sales_feasibility_reviews()) THEN RAISE EXCEPTION 'inactive access'; END IF;
END;
$audit$;
ROLLBACK;
