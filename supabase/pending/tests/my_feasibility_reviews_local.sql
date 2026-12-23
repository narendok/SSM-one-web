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
DECLARE target_review uuid := (SELECT review_id FROM public.list_my_sales_feasibility_reviews());
        request_id uuid := gen_random_uuid();
BEGIN
  UPDATE public.master_specifications SET current_version=1;
  UPDATE public.customer_requirement_revisions SET requirement_data = requirement_data || '{"summary":"Only assigned scope"}'::jsonb
    WHERE id='00000000-0000-4000-8000-000000000081';
  IF NOT EXISTS (SELECT FROM public.list_my_sales_feasibility_reviews()
    WHERE source_current AND requirement_summary='Only assigned scope' AND workstreams='["HARDWARE"]'::jsonb AND findings='private') THEN RAISE EXCEPTION 'current review missing'; END IF;
  BEGIN
    UPDATE public.customer_requirement_revisions SET requirement_data=jsonb_set(requirement_data,'{source,customer_id}','"other"')
      WHERE id='00000000-0000-4000-8000-000000000081';
    IF EXISTS (SELECT FROM public.list_my_sales_feasibility_reviews() WHERE source_current OR findings IS NOT NULL OR requirement_summary IS NOT NULL OR workstreams IS NOT NULL)
      THEN RAISE EXCEPTION 'scope mismatch exposed'; END IF;
    BEGIN
      PERFORM public.record_requirement_feasibility_response(target_review,'feasible','Ready',NULL,NULL,request_id);
      RAISE EXCEPTION 'Mismatched scope accepted';
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM <> 'Feasibility source changed. Request a current assignment from Sales.' THEN RAISE; END IF;
    END;
    BEGIN
      INSERT INTO public.sales_feasibility_condition_resolutions(review_id,reviewer_id,source_revision_id,master_version_id,resolution)
        SELECT id, reviewer_user_id, source_revision_id, master_specification_version_id, 'Reviewed evidence'
        FROM public.requirement_feasibility_reviews WHERE id=target_review;
      RAISE EXCEPTION 'Mismatched resolution accepted';
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM <> 'Feasibility source changed. Request a current assignment from Sales.' THEN RAISE; END IF;
    END;
    RAISE EXCEPTION 'restore fixture';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'restore fixture' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.record_requirement_feasibility_response(target_review,'feasible_with_conditions','Ready','Verify fit',NULL,request_id);
    INSERT INTO public.sales_feasibility_condition_resolutions(review_id,reviewer_id,source_revision_id,master_version_id,assumptions,resolution)
      SELECT id,reviewer_user_id,source_revision_id,master_specification_version_id,assumptions,'Fit verified on prototype'
      FROM public.requirement_feasibility_reviews WHERE id=target_review;
    IF NOT EXISTS (SELECT FROM public.list_my_sales_feasibility_reviews()
      WHERE review_id=target_review AND resolution='Fit verified on prototype' AND source_current)
      THEN RAISE EXCEPTION 'Current resolution missing'; END IF;
    RAISE EXCEPTION 'restore fixture';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'restore fixture' THEN RAISE; END IF;
  END;
  UPDATE public.master_specifications SET current_version=2;
  IF NOT EXISTS (SELECT FROM public.list_my_sales_feasibility_reviews()
    WHERE NOT source_current AND specification_version_number=1 AND findings IS NULL AND requirement_summary IS NULL AND workstreams IS NULL
      AND requirement_title='Earlier assignment') THEN RAISE EXCEPTION 'history not masked'; END IF;
  FOR counter IN 1..2 LOOP
    IF counter = 2 THEN
      UPDATE public.master_specifications SET current_version=1;
      UPDATE public.customer_requirements SET current_revision=2;
    END IF;
    BEGIN
      PERFORM public.record_requirement_feasibility_response(target_review,'feasible','Ready',NULL,NULL,request_id);
      RAISE EXCEPTION 'Historical response accepted';
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM <> 'Feasibility source changed. Request a current assignment from Sales.' THEN RAISE; END IF;
    END;
    IF EXISTS (SELECT FROM public.requirement_feasibility_response_requests WHERE request_key=request_id)
      OR EXISTS (SELECT FROM public.activity_log WHERE entity_id=target_review AND action='responded')
      OR NOT EXISTS (SELECT FROM public.requirement_feasibility_reviews WHERE id=target_review AND status='pending')
    THEN RAISE EXCEPTION 'A rejected review left side effects'; END IF;
  END LOOP;
  UPDATE public.customer_requirements SET current_revision=1;
  BEGIN
    PERFORM public.record_requirement_feasibility_response(target_review,'feasible_with_conditions','Ready',NULL,E'\t ',request_id);
    RAISE EXCEPTION 'Accepted empty conditions';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'A conditional verdict requires a condition or risk' THEN RAISE; END IF;
  END;
  PERFORM public.record_requirement_feasibility_response(target_review,'feasible','Ready',NULL,NULL,request_id);
  UPDATE public.master_specifications SET current_version=2;
  IF public.record_requirement_feasibility_response(target_review,'feasible','Ready',NULL,NULL,request_id)
       IS DISTINCT FROM target_review
    OR (SELECT count(*) FROM public.activity_log WHERE entity_id=target_review AND action='responded') <> 1
    OR (SELECT count(*) FROM public.requirement_feasibility_response_requests WHERE request_key=request_id) <> 1
  THEN RAISE EXCEPTION 'Exact retry failed or duplicated evidence'; END IF;
  UPDATE public.employees SET employment_status='EXITED';
  IF EXISTS (SELECT FROM public.list_my_sales_feasibility_reviews()) THEN RAISE EXCEPTION 'inactive access'; END IF;
END;
$audit$;
ROLLBACK;
