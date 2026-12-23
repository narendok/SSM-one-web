-- Pending UI read model. Install after the signed baseline and resolution package. The installed response writer and receipt remain authoritative.
BEGIN;
CREATE FUNCTION public.list_my_sales_feasibility_reviews()
RETURNS TABLE (
  review_id uuid, requirement_id uuid, source_revision_id uuid,
  master_specification_version_id uuid, source_revision_number integer,
  specification_version_number integer, requirement_title text, department_name text,
  status text, findings text, assumptions text, risks text, resolution text, source_current boolean,
  requirement_summary text, workstreams jsonb
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT review.id, requirement.id, revision.id, version.id, revision.revision_number,
    version.version_number, CASE WHEN pins.current_pair THEN requirement.title ELSE 'Earlier assignment' END,
    department.name, review.status,
    CASE WHEN pins.current_pair THEN review.findings END,
    CASE WHEN pins.current_pair THEN review.assumptions END,
    CASE WHEN pins.current_pair THEN review.risks END,
    CASE WHEN pins.current_pair THEN resolution.resolution END, pins.current_pair,
    CASE WHEN pins.current_pair AND pins.scope_matches AND jsonb_typeof(revision.requirement_data->'summary') = 'string'
      THEN revision.requirement_data->>'summary' END,
    CASE WHEN pins.current_pair AND pins.scope_matches THEN review.applicable_workstreams END
  FROM public.requirement_feasibility_reviews review
  JOIN public.customer_requirements requirement ON requirement.id = review.requirement_id
  JOIN public.customer_requirement_revisions revision ON revision.id = review.source_revision_id
    AND revision.requirement_id = requirement.id AND revision.revision_number <= requirement.current_revision
    AND revision.revision_number = review.source_revision_number
  JOIN public.master_specification_versions version ON version.id = review.master_specification_version_id
    AND version.version_number = review.master_specification_version_number
  JOIN public.master_specifications specification ON specification.id = version.specification_id
    AND specification.opportunity_id = requirement.opportunity_id
    AND specification.customer_id = requirement.customer_id AND specification.current_version >= version.version_number
  CROSS JOIN LATERAL (SELECT revision.revision_number = requirement.current_revision
    AND version.version_number = specification.current_version AS current_pair,
    revision.requirement_data #>> '{source,master_specification_version_id}' = version.id::text
    AND revision.requirement_data #>> '{source,master_specification_version_number}' = version.version_number::text
    AND revision.requirement_data #>> '{source,customer_id}' = requirement.customer_id::text
    AND revision.requirement_data #>> '{source,opportunity_id}' = requirement.opportunity_id::text
    AND review.applicable_workstreams = version.specification_data->'workstreams' AS scope_matches) pins
  JOIN public.departments department ON department.id = review.department_id AND department.is_active
  LEFT JOIN public.sales_feasibility_condition_resolutions resolution
    ON resolution.review_id = review.id AND resolution.reviewer_id = review.reviewer_user_id
    AND resolution.source_revision_id = revision.id AND resolution.master_version_id = version.id
    AND resolution.assumptions IS NOT DISTINCT FROM review.assumptions
    AND resolution.risks IS NOT DISTINCT FROM review.risks
  WHERE review.reviewer_user_id = auth.uid()
    AND public.has_permission(auth.uid(), 'engineering.manage')
    AND EXISTS (
      SELECT 1 FROM public.employees employee
      JOIN public.employee_departments membership ON membership.employee_id = employee.id
      WHERE employee.user_id = auth.uid() AND employee.employment_status = 'ACTIVE'
        AND membership.department_id = review.department_id
    )
  ORDER BY pins.current_pair DESC, CASE WHEN review.status IN ('pending', 'in_review') THEN 0 ELSE 1 END, requirement.title, review.id
$$;
REVOKE ALL ON FUNCTION public.list_my_sales_feasibility_reviews() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_my_sales_feasibility_reviews() TO authenticated;
-- Guard the actual transition, after the writer has checked for an exact replay.
-- Existing receipts can still be read without updating a historical review.
CREATE FUNCTION public.require_current_feasibility_response_source()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $guard$
BEGIN
  IF NEW.status = 'feasible_with_conditions' AND
     concat_ws(' ', NEW.assumptions, NEW.risks) !~ '[^[:space:]]' THEN
    RAISE EXCEPTION 'A conditional verdict requires a condition or risk';
  END IF;
  PERFORM 1
    FROM public.customer_requirements requirement
    JOIN public.customer_requirement_revisions revision
      ON revision.requirement_id = requirement.id AND revision.revision_number = requirement.current_revision
    JOIN public.master_specifications specification
      ON specification.customer_id = requirement.customer_id AND specification.opportunity_id = requirement.opportunity_id
    JOIN public.master_specification_versions version
      ON version.specification_id = specification.id AND version.version_number = specification.current_version
   WHERE requirement.id = NEW.requirement_id
     AND revision.id = NEW.source_revision_id AND revision.revision_number = NEW.source_revision_number
     AND version.id = NEW.master_specification_version_id AND version.version_number = NEW.master_specification_version_number
   FOR SHARE OF requirement, revision, specification, version;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Feasibility source changed. Request a current assignment from Sales.';
  END IF;
  RETURN NEW;
END;
$guard$;
REVOKE ALL ON FUNCTION public.require_current_feasibility_response_source() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER require_current_feasibility_response_source
BEFORE UPDATE OF status ON public.requirement_feasibility_reviews
FOR EACH ROW WHEN (OLD.status IN ('pending','in_review')
  AND NEW.status IN ('feasible','feasible_with_conditions','not_feasible'))
EXECUTE FUNCTION public.require_current_feasibility_response_source();
COMMIT;
