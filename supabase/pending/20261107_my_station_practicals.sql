BEGIN;
CREATE FUNCTION public.my_station_practicals()
RETURNS TABLE(employee_id uuid, employee_name text, employee_code text, station_id uuid,
  station_code text, reviewer text, evidence_ref text, practical_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT DISTINCT e.id, e.display_name::text, e.employee_code::text, a.station_id, w.workstation_code::text,
    CASE WHEN a.l1_user_id=auth.uid() THEN 'L1' ELSE 'QA' END, p.evidence_ref, p.id
  FROM public.hr_station_assessors a
  JOIN public.workstations w ON w.id=a.station_id
  JOIN public.departments d ON d.id=a.department_id AND d.is_active
  JOIN public.employee_departments m ON m.department_id=d.id
  JOIN public.employees e ON e.id=m.employee_id AND e.employment_status='ACTIVE'
  JOIN public.hr_skill_baselines b ON b.employee_id=e.id
  JOIN public.hr_employee_onboardings o ON o.id=b.onboarding_id AND o.employee_id=e.id
  LEFT JOIN public.hr_station_practicals p ON p.employee_id=e.id AND p.station_id=a.station_id
    AND p.l1_user_id=a.l1_user_id AND p.department_id=d.id
  WHERE a.enabled AND o.status IN ('in_progress','completed')
    AND e.user_id<>auth.uid() AND e.user_id<>a.l1_user_id
    AND EXISTS (SELECT FROM public.employees WHERE user_id=auth.uid() AND employment_status='ACTIVE')
    AND EXISTS (SELECT FROM public.employees WHERE user_id=a.l1_user_id AND employment_status='ACTIVE')
    AND ((a.l1_user_id=auth.uid() AND p.id IS NULL)
      OR (a.l1_user_id<>auth.uid() AND p.id IS NOT NULL AND p.qa_at IS NULL AND EXISTS (
        SELECT FROM public.departments WHERE code='QA' AND is_active AND department_lead_user_id=auth.uid())))
  ORDER BY 5, 3, 1, 4, 8
$$;
REVOKE ALL ON FUNCTION public.my_station_practicals() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.my_station_practicals() TO authenticated;
COMMIT;
