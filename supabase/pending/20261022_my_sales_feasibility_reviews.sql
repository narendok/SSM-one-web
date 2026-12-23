-- Pending UI read model. Install after the signed baseline and resolution package. The installed response writer and receipt remain authoritative.
BEGIN;
-- Keep the review list and both decision paths on the same source identity.
CREATE FUNCTION public.feasibility_scope_matches(
  r public.requirement_feasibility_reviews, req public.customer_requirements,
  rev public.customer_requirement_revisions, spec public.master_specifications,
  v public.master_specification_versions
) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $scope$
  SELECT (
    r.requirement_id = req.id AND rev.requirement_id = req.id
    AND r.source_revision_id = rev.id AND r.source_revision_number = rev.revision_number
    AND rev.revision_number = req.current_revision
    AND r.master_specification_version_id = v.id AND r.master_specification_version_number = v.version_number
    AND v.specification_id = spec.id AND spec.current_version = v.version_number
    AND spec.customer_id = req.customer_id AND spec.opportunity_id = req.opportunity_id
    AND rev.requirement_data #>> '{source,master_specification_version_id}' = v.id::text
    AND rev.requirement_data #>> '{source,master_specification_version_number}' = v.version_number::text
    AND rev.requirement_data #>> '{source,customer_id}' = req.customer_id::text
    AND rev.requirement_data #>> '{source,opportunity_id}' = req.opportunity_id::text
    AND r.applicable_workstreams = v.specification_data->'workstreams'
    AND CASE WHEN jsonb_typeof(r.applicable_workstreams) = 'array'
      THEN jsonb_array_length(r.applicable_workstreams) > 0 ELSE false END
  ) IS TRUE
$scope$;
REVOKE ALL ON FUNCTION public.feasibility_scope_matches(public.requirement_feasibility_reviews,
  public.customer_requirements, public.customer_requirement_revisions, public.master_specifications,
  public.master_specification_versions) FROM PUBLIC, anon, authenticated;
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
    CASE WHEN pins.current_pair AND jsonb_typeof(revision.requirement_data->'summary') = 'string'
      THEN revision.requirement_data->>'summary' END,
    CASE WHEN pins.current_pair THEN review.applicable_workstreams END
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
  CROSS JOIN LATERAL (SELECT public.feasibility_scope_matches(
    review, requirement, revision, specification, version) AS current_pair) pins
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
     AND public.feasibility_scope_matches(NEW, requirement, revision, specification, version)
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
CREATE FUNCTION public.require_current_resolution_source()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $guard$
BEGIN
  PERFORM 1 FROM public.requirement_feasibility_reviews r
    JOIN public.customer_requirements req ON req.id = r.requirement_id
    JOIN public.customer_requirement_revisions rev ON rev.id = NEW.source_revision_id
    JOIN public.master_specification_versions v ON v.id = NEW.master_version_id
    JOIN public.master_specifications spec ON spec.id = v.specification_id
   WHERE r.id = NEW.review_id AND r.reviewer_user_id = NEW.reviewer_id
     AND public.feasibility_scope_matches(r, req, rev, spec, v)
   FOR SHARE OF r, req, rev, spec, v;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Feasibility source changed. Request a current assignment from Sales.';
  END IF;
  RETURN NEW;
END;
$guard$;
REVOKE ALL ON FUNCTION public.require_current_resolution_source() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER require_current_resolution_source
BEFORE INSERT ON public.sales_feasibility_condition_resolutions
FOR EACH ROW EXECUTE FUNCTION public.require_current_resolution_source();
COMMIT;
