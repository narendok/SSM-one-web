-- Pending UI read model. Install after the signed baseline and resolution package. The installed response writer and receipt remain authoritative.
BEGIN;
CREATE FUNCTION public.list_my_sales_feasibility_reviews()
RETURNS TABLE (
  review_id uuid, requirement_id uuid, source_revision_id uuid,
  master_specification_version_id uuid, source_revision_number integer,
  specification_version_number integer, requirement_title text, department_name text,
  status text, findings text, assumptions text, risks text, resolution text, source_current boolean
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT review.id, requirement.id, revision.id, version.id, revision.revision_number,
    version.version_number, CASE WHEN pins.current_pair THEN requirement.title ELSE 'Earlier assignment' END,
    department.name, review.status,
    CASE WHEN pins.current_pair THEN review.findings END,
    CASE WHEN pins.current_pair THEN review.assumptions END,
    CASE WHEN pins.current_pair THEN review.risks END,
    CASE WHEN pins.current_pair THEN resolution.resolution END, pins.current_pair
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
    AND version.version_number = specification.current_version AS current_pair) pins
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
COMMIT;
