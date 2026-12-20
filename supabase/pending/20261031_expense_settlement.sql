BEGIN;
CREATE TABLE public.expense_settlements (
  expense_id uuid PRIMARY KEY REFERENCES public.quick_expenses(id),
  actor_user_id uuid NOT NULL,
  settled_on date NOT NULL,
  payment_reference text NOT NULL CHECK (char_length(btrim(payment_reference)) BETWEEN 1 AND 200),
  amount numeric NOT NULL CHECK (amount > 0),
  currency text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.expense_settlements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.expense_settlements FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.expense_settlements TO authenticated;
CREATE POLICY expense_settlement_read ON public.expense_settlements FOR SELECT TO authenticated USING (
  EXISTS (SELECT 1 FROM public.quick_expenses e WHERE e.id = expense_id
    AND (e.requester_id = auth.uid() OR public.has_permission(auth.uid(), 'finance.edit')))
);

CREATE FUNCTION public.record_expense_settlement(p_expense uuid, p_settled_on date, p_reference text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_expense public.quick_expenses%ROWTYPE;
  v_prior public.expense_settlements%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR NOT COALESCE(public.has_permission(v_actor, 'finance.edit'), false)
    OR p_settled_on IS NULL OR p_settled_on > CURRENT_DATE
    OR COALESCE(char_length(btrim(p_reference)), 0) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'Finance permission, settlement date and payment reference are required';
  END IF;
  SELECT * INTO v_expense FROM public.quick_expenses WHERE id = p_expense FOR UPDATE;
  IF NOT FOUND OR v_expense.requester_id = v_actor THEN RAISE EXCEPTION 'Expense settlement is unavailable'; END IF;
  SELECT * INTO v_prior FROM public.expense_settlements WHERE expense_id = p_expense;
  IF FOUND THEN
    IF v_prior.settled_on = p_settled_on AND v_prior.payment_reference = btrim(p_reference)
      AND v_prior.actor_user_id = v_actor THEN RETURN p_expense; END IF;
    RAISE EXCEPTION 'An expense settlement has already been recorded';
  END IF;

  IF v_expense.status IS DISTINCT FROM 'APPROVED' OR v_expense.finance_reviewed_at IS NULL
    OR p_settled_on < v_expense.finance_reviewed_at::date
    OR NOT EXISTS (
      SELECT 1 FROM public.expense_review_decisions d WHERE d.expense_id = p_expense
      AND d.stage = 'FINANCE' AND d.decision = 'APPROVED' AND d.actor_user_id = v_expense.finance_reviewed_by
    ) THEN RAISE EXCEPTION 'A recorded Finance approval must precede settlement'; END IF;

  INSERT INTO public.expense_settlements (expense_id, actor_user_id, settled_on, payment_reference, amount, currency)
  VALUES (p_expense, v_actor, p_settled_on, btrim(p_reference), v_expense.amount, v_expense.currency);
  INSERT INTO public.activity_log (actor_user_id, module_key, entity_type, entity_id, action, summary, after_data)
  VALUES (v_actor, 'finance', 'quick_expense', p_expense, 'expense_settlement_recorded', 'Recorded external expense settlement.',
    jsonb_build_object('settled_on', p_settled_on, 'payment_reference', btrim(p_reference),
      'amount', v_expense.amount, 'currency', v_expense.currency));
  RETURN p_expense;
END;
$$;
REVOKE ALL ON FUNCTION public.record_expense_settlement(uuid, date, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_expense_settlement(uuid, date, text) TO authenticated;
CREATE FUNCTION public.get_expense_settlement(p_expense uuid)
RETURNS TABLE(settled_on date, payment_reference text, amount numeric, currency text, can_record boolean)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $$
  SELECT settlement.settled_on, settlement.payment_reference, settlement.amount, settlement.currency,
    settlement.expense_id IS NULL AND expense.requester_id <> auth.uid()
      AND expense.status = 'APPROVED' AND expense.finance_reviewed_at IS NOT NULL
      AND public.has_permission(auth.uid(), 'finance.edit')
      AND review.finance_decision = 'APPROVED'
  FROM public.quick_expenses expense
  LEFT JOIN public.expense_settlements settlement ON settlement.expense_id = expense.id
  LEFT JOIN LATERAL public.get_expense_review(expense.id) review ON true
  WHERE expense.id = p_expense AND auth.uid() IS NOT NULL
    AND (expense.requester_id = auth.uid() OR public.has_permission(auth.uid(), 'finance.edit'))
$$;
REVOKE ALL ON FUNCTION public.get_expense_settlement(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_expense_settlement(uuid) TO authenticated;
COMMIT;
