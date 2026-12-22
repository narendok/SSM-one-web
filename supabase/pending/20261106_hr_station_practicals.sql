-- Pending after hr_skill_baselines. Configure station assignments through reviewed settings.
-- A practical certificate alone does not grant batch access or establish shift ESD clearance.
BEGIN;
CREATE TABLE public.hr_station_assessors (
  station_id uuid PRIMARY KEY REFERENCES public.workstations(id),
  department_id uuid NOT NULL REFERENCES public.departments(id),
  l1_user_id uuid NOT NULL,
  enabled boolean NOT NULL DEFAULT false
);
CREATE TABLE public.hr_station_practicals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.hr_skill_baselines(employee_id),
  station_id uuid NOT NULL REFERENCES public.hr_station_assessors(station_id),
  department_id uuid NOT NULL REFERENCES public.departments(id),
  evidence_ref text NOT NULL CHECK (length(btrim(evidence_ref)) BETWEEN 1 AND 200),
  l1_user_id uuid NOT NULL,
  l1_at timestamptz NOT NULL DEFAULT now(),
  qa_user_id uuid CHECK (qa_user_id <> l1_user_id),
  qa_at timestamptz,
  CHECK ((qa_user_id IS NULL) = (qa_at IS NULL)),
  UNIQUE (employee_id, station_id, evidence_ref)
);
ALTER TABLE public.hr_station_assessors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_station_practicals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hr_station_assessors, public.hr_station_practicals FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.hr_station_practicals TO authenticated;
CREATE POLICY training_practical_read ON public.hr_station_practicals FOR SELECT TO authenticated
  USING (public.can_manage_training(auth.uid()));

CREATE FUNCTION public.sign_station_practical(p_employee uuid, p_station uuid, p_evidence text, p_role text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  actor uuid := auth.uid();
  assignment public.hr_station_assessors%ROWTYPE;
  assessment public.hr_station_practicals%ROWTYPE;
  evidence text := btrim(p_evidence);
BEGIN
  IF actor IS NULL OR p_role IS NULL OR p_role NOT IN ('L1','QA') OR evidence IS NULL
    OR length(evidence) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'Invalid practical sign-off'; END IF;
  SELECT * INTO assignment FROM public.hr_station_assessors WHERE station_id=p_station AND enabled FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT FROM public.employees e WHERE e.user_id=actor AND e.employment_status='ACTIVE'
  ) THEN RAISE EXCEPTION 'Active station assessor required'; END IF;
  IF p_role='L1' AND actor<>assignment.l1_user_id THEN RAISE EXCEPTION 'Assigned L1 required'; END IF;
  IF p_role='QA' AND (actor=assignment.l1_user_id OR NOT EXISTS (
    SELECT FROM public.departments WHERE is_active AND code='QA' AND department_lead_user_id=actor
  )) THEN RAISE EXCEPTION 'Independent QA lead required'; END IF;
  IF NOT EXISTS (SELECT FROM public.employees WHERE user_id=assignment.l1_user_id AND employment_status='ACTIVE')
    THEN RAISE EXCEPTION 'Active L1 required'; END IF;
  IF NOT EXISTS (
    SELECT FROM public.employees e JOIN public.employee_departments m ON m.employee_id=e.id
    JOIN public.departments d ON d.id=m.department_id AND d.is_active
    JOIN public.hr_skill_baselines b ON b.employee_id=e.id
    JOIN public.hr_employee_onboardings o ON o.id=b.onboarding_id AND o.employee_id=e.id
    WHERE e.id=p_employee AND e.employment_status='ACTIVE' AND e.user_id<>actor
      AND e.user_id<>assignment.l1_user_id AND d.id=assignment.department_id
      AND o.status IN ('in_progress','completed')
  ) THEN RAISE EXCEPTION 'Eligible trainee required'; END IF;

  SELECT * INTO assessment FROM public.hr_station_practicals
    WHERE employee_id=p_employee AND station_id=p_station AND evidence_ref=evidence FOR UPDATE;
  IF FOUND THEN
    IF assessment.department_id<>assignment.department_id OR assessment.l1_user_id<>assignment.l1_user_id
      THEN RAISE EXCEPTION 'Assignment changed. A new practical is required'; END IF;
    IF p_role='L1' OR assessment.qa_user_id=actor THEN RETURN assessment.id; END IF;
    IF assessment.qa_user_id IS NOT NULL THEN RAISE EXCEPTION 'QA sign-off already recorded'; END IF;
    UPDATE public.hr_station_practicals SET qa_user_id=actor, qa_at=now() WHERE id=assessment.id;
  ELSE
    IF p_role<>'L1' THEN RAISE EXCEPTION 'Matching L1 assessment required'; END IF;
    INSERT INTO public.hr_station_practicals(employee_id,station_id,department_id,evidence_ref,l1_user_id)
      VALUES(p_employee,p_station,assignment.department_id,evidence,actor) RETURNING * INTO assessment;
  END IF;
  INSERT INTO public.activity_log(actor_user_id,module_key,entity_type,entity_id,action,summary,after_data)
    VALUES(actor,'hr','station_practical',assessment.id,'signed_'||lower(p_role),'Practical assessment signed',
      jsonb_build_object('employee_id',p_employee,'station_id',p_station));
  RETURN assessment.id;
END;
$$;
REVOKE ALL ON FUNCTION public.sign_station_practical(uuid,uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sign_station_practical(uuid,uuid,text,text) TO authenticated;
COMMIT;
