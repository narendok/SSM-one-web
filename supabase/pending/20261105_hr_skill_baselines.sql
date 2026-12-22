BEGIN;
-- HLPL/F/HR/03 records entry to supervised work. Station sign-offs are separate.
CREATE TABLE public.hr_skill_baselines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL UNIQUE REFERENCES public.employees(id),
  onboarding_id uuid NOT NULL UNIQUE REFERENCES public.hr_employee_onboardings(id),
  status text NOT NULL DEFAULT 'TRAINEE_SUPERVISED' CHECK (status = 'TRAINEE_SUPERVISED'),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  recorded_by uuid
);
ALTER TABLE public.hr_skill_baselines ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hr_skill_baselines FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.hr_skill_baselines TO authenticated;
CREATE POLICY training_baseline_read ON public.hr_skill_baselines FOR SELECT TO authenticated
  USING (public.can_manage_training(auth.uid()));

CREATE FUNCTION public.register_supervised_joiner() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM 'not_started' THEN RETURN NEW; END IF;
  INSERT INTO public.hr_skill_baselines(employee_id,onboarding_id,recorded_by)
    VALUES (NEW.employee_id,NEW.id,COALESCE(auth.uid(),NEW.created_by));
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.register_supervised_joiner() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER register_supervised_joiner AFTER INSERT OR UPDATE OF status ON public.hr_employee_onboardings
  FOR EACH ROW WHEN (NEW.status = 'in_progress')
  EXECUTE FUNCTION public.register_supervised_joiner();
COMMIT;
