BEGIN;
CREATE TABLE public.expense_review_decisions (
  expense_id uuid NOT NULL REFERENCES public.quick_expenses(id),
  stage text NOT NULL CHECK (stage IN ('MANAGER', 'FINANCE')),
  decision text NOT NULL CHECK (decision IN ('APPROVED', 'REJECTED')),
  actor_user_id uuid NOT NULL,
  note text NOT NULL CHECK (char_length(btrim(note)) BETWEEN 1 AND 2000),
  decided_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (expense_id, stage)
);
ALTER TABLE public.expense_review_decisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.expense_review_decisions FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.record_expense_review(p_expense uuid, p_stage text, p_decision text, p_note text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_expense public.quick_expenses%ROWTYPE;
  v_manager public.expense_review_decisions%ROWTYPE;
  v_prior public.expense_review_decisions%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR p_stage IS NULL OR p_stage NOT IN ('MANAGER', 'FINANCE')
    OR p_decision IS NULL OR p_decision NOT IN ('APPROVED', 'REJECTED')
    OR COALESCE(char_length(btrim(p_note)), 0) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION 'An authorized decision and note are required';
  END IF;

  SELECT * INTO v_expense FROM public.quick_expenses WHERE id = p_expense FOR UPDATE;
  IF NOT FOUND OR v_expense.requester_id = v_actor THEN RAISE EXCEPTION 'Expense review is unavailable'; END IF;
  IF p_stage = 'MANAGER' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.employees requester
      JOIN public.employees manager ON manager.user_id = CASE WHEN v_expense.manager_route_captured THEN v_expense.reporting_manager_at_submission
        ELSE requester.reporting_manager_user_id END
      WHERE requester.user_id = v_expense.requester_id AND requester.employment_status = 'ACTIVE'
        AND manager.user_id = v_actor AND manager.employment_status = 'ACTIVE'
    ) THEN RAISE EXCEPTION 'Only the assigned active reporting manager may review'; END IF;
  ELSE
    IF NOT COALESCE(public.has_permission(v_actor, 'finance.edit'), false) THEN
      RAISE EXCEPTION 'Finance review permission is required';
    END IF;
    SELECT * INTO v_manager FROM public.expense_review_decisions
      WHERE expense_id = p_expense AND stage = 'MANAGER';
    IF NOT FOUND OR v_manager.decision <> 'APPROVED' OR v_manager.actor_user_id = v_actor THEN
      RAISE EXCEPTION 'An independent Finance review requires prior manager approval';
    END IF;
  END IF;

  SELECT * INTO v_prior FROM public.expense_review_decisions WHERE expense_id = p_expense AND stage = p_stage;
  IF FOUND THEN
    IF v_prior.actor_user_id = v_actor AND v_prior.decision = p_decision AND v_prior.note = btrim(p_note) THEN
      RETURN p_expense;
    END IF;
    RAISE EXCEPTION 'This expense review has already been decided';
  END IF;
  IF upper(v_expense.status) <> 'SUBMITTED' OR v_expense.finance_reviewed_at IS NOT NULL
    OR v_expense.finance_reviewed_by IS NOT NULL THEN RAISE EXCEPTION 'Only submitted expenses awaiting review can be decided'; END IF;

  INSERT INTO public.expense_review_decisions (expense_id, stage, decision, actor_user_id, note)
  VALUES (p_expense, p_stage, p_decision, v_actor, btrim(p_note));
  IF p_stage = 'FINANCE' THEN
    UPDATE public.quick_expenses SET status = p_decision, finance_reviewed_at = now(),
      finance_reviewed_by = v_actor, finance_notes = btrim(p_note) WHERE id = p_expense;
  ELSIF p_decision = 'REJECTED' THEN
    UPDATE public.quick_expenses SET status = 'REJECTED' WHERE id = p_expense;
  END IF;
  INSERT INTO public.activity_log (actor_user_id, module_key, entity_type, entity_id, action, summary, after_data)
  VALUES (v_actor, 'finance', 'quick_expense', p_expense, 'expense_review_decided', 'Recorded expense review.',
    jsonb_build_object('stage', p_stage, 'decision', p_decision, 'note', btrim(p_note)));
  RETURN p_expense;
END;
$$;
REVOKE ALL ON FUNCTION public.record_expense_review(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_expense_review(uuid, text, text, text) TO authenticated;
CREATE FUNCTION public.get_expense_review(p_expense uuid)
RETURNS TABLE(manager_decision text, finance_decision text, next_stage text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_expense public.quick_expenses%ROWTYPE;
  v_is_manager boolean;
  v_is_finance boolean;
  v_manager public.expense_review_decisions%ROWTYPE;
BEGIN
  IF v_actor IS NULL THEN RETURN; END IF;
  SELECT * INTO v_expense FROM public.quick_expenses WHERE id = p_expense;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT EXISTS (
    SELECT 1 FROM public.employees requester
    JOIN public.employees manager ON manager.user_id = CASE WHEN v_expense.manager_route_captured THEN v_expense.reporting_manager_at_submission
        ELSE requester.reporting_manager_user_id END
    WHERE requester.user_id = v_expense.requester_id AND requester.employment_status = 'ACTIVE'
      AND manager.user_id = v_actor AND manager.employment_status = 'ACTIVE'
  ) INTO v_is_manager;
  v_is_finance := COALESCE(public.has_permission(v_actor, 'finance.edit'), false);
  IF v_actor <> v_expense.requester_id AND NOT v_is_manager AND NOT v_is_finance THEN RETURN; END IF;
  SELECT * INTO v_manager FROM public.expense_review_decisions WHERE expense_id = p_expense AND stage = 'MANAGER';
  manager_decision := v_manager.decision;
  SELECT decision INTO finance_decision FROM public.expense_review_decisions WHERE expense_id = p_expense AND stage = 'FINANCE';
  IF v_actor <> v_expense.requester_id AND upper(v_expense.status) = 'SUBMITTED'
    AND v_expense.finance_reviewed_at IS NULL AND v_expense.finance_reviewed_by IS NULL THEN
    IF manager_decision IS NULL AND v_is_manager THEN next_stage := 'MANAGER';
    ELSIF manager_decision = 'APPROVED' AND finance_decision IS NULL
      AND v_is_finance AND v_manager.actor_user_id <> v_actor THEN next_stage := 'FINANCE';
    END IF;
  END IF;
  RETURN NEXT;
END;
$$;
REVOKE ALL ON FUNCTION public.get_expense_review(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_expense_review(uuid) TO authenticated;
CREATE FUNCTION public.list_my_expense_reviews(p_offset integer DEFAULT 0)
RETURNS TABLE(expense_id uuid, expense_number text, next_stage text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $$
  SELECT expense.id, expense.expense_number, review.next_stage
  FROM public.quick_expenses expense
  CROSS JOIN LATERAL public.get_expense_review(expense.id) review
  WHERE auth.uid() IS NOT NULL AND upper(expense.status) = 'SUBMITTED'
    AND expense.requester_id <> auth.uid() AND review.next_stage IS NOT NULL
  ORDER BY expense.created_at, expense.id
  LIMIT 21 OFFSET GREATEST(p_offset, 0)
$$;
REVOKE ALL ON FUNCTION public.list_my_expense_reviews(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_my_expense_reviews(integer) TO authenticated;
COMMIT;
