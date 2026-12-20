BEGIN;

CREATE FUNCTION public.list_assigned_project_bom_reviews()
RETURNS TABLE (
  request_id uuid, project_id uuid, bom_number text, bom_revision text,
  status text, submitted_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT request.id, request.project_id, request.pinned_bom_number,
    request.pinned_bom_revision, request.status, request.submitted_at
  FROM public.project_bom_procurement_review_requests AS request
  WHERE public.has_permission(auth.uid(), 'procurement.edit')
    AND EXISTS (
      SELECT 1
      FROM public.employees AS employee
      JOIN public.employee_departments AS membership ON membership.employee_id = employee.id
      JOIN public.departments AS department ON department.id = membership.department_id
      JOIN public.project_team_members AS team ON team.employee_id = employee.id
      WHERE employee.user_id = auth.uid()
        AND employee.employment_status = 'ACTIVE'
        AND department.is_active
        AND department.code IN ('PURCHASE', 'PROCUREMENT', 'PUR', 'PD', 'PUR/PD')
        AND team.project_id = request.project_id
    )
  ORDER BY request.submitted_at DESC, request.id DESC
  LIMIT 100
$$;

REVOKE ALL ON FUNCTION public.list_assigned_project_bom_reviews() FROM PUBLIC, anon, authenticated, service_role;
-- Grant execution only in the reviewed activation alongside the existing review RPCs.
COMMIT;
