-- Pending read-only project lineage. Install after controlled Sales Project Start.
BEGIN;
CREATE FUNCTION public.read_project_approved_baseline_source(p_project uuid)
RETURNS TABLE (
  baseline_number text, requirement_revision integer, specification_number text,
  specification_revision integer, opportunity_number text, enquiry_number text,
  signed_at timestamptz, started_at timestamptz, start_decision text,
  workstreams text[], parameter_count integer, signed_parameters jsonb, signed_scope jsonb
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT baseline.baseline_number, baseline.revision_number, specification.specification_number,
    version.version_number, opportunity.opportunity_number, enquiry.enquiry_number,
    signoff.signed_at, start_receipt.started_at, start_receipt.decision,
    ARRAY(SELECT jsonb_array_elements_text(
      CASE WHEN jsonb_typeof(baseline.requirement_snapshot->'applicable_workstreams') = 'array'
        THEN baseline.requirement_snapshot->'applicable_workstreams' ELSE '[]'::jsonb END
    )),
    CASE WHEN jsonb_typeof(signoff.review_scope->'guidedParameters') = 'array'
      THEN jsonb_array_length(signoff.review_scope->'guidedParameters') ELSE 0 END,
    CASE WHEN jsonb_typeof(signoff.review_scope->'guidedParameters') = 'array'
      THEN signoff.review_scope->'guidedParameters' ELSE '[]'::jsonb END
    , jsonb_strip_nulls(jsonb_build_object(
      'requirementSummary', signoff.review_scope->>'requirementSummary',
      'developmentScope', signoff.review_scope->>'developmentScope',
      'powerAndUnits', signoff.review_scope->>'powerAndUnits',
      'interfaces', signoff.review_scope->>'interfaces',
      'connectivityAndGnss', signoff.review_scope->>'connectivityAndGnss',
      'environmentAndIp', signoff.review_scope->>'environmentAndIp',
      'requestedStandards', signoff.review_scope->>'requestedStandards',
      'exclusions', signoff.review_scope->>'exclusions'
    ))
  FROM public.projects project
  JOIN public.requirement_baselines baseline ON baseline.id = project.requirement_baseline_id
    AND baseline.status = 'project_initiated'
  JOIN public.sales_project_start_receipts start_receipt
    ON start_receipt.project_id = project.id AND start_receipt.baseline_id = baseline.id
  JOIN public.sales_project_handovers handover
    ON handover.id = start_receipt.handover_id AND handover.project_id = project.id
    AND handover.baseline_id = baseline.id AND handover.status = 'completed'
  JOIN public.customer_requirements requirement ON requirement.id = baseline.requirement_id
    AND requirement.opportunity_id = project.opportunity_id AND requirement.customer_id = project.customer_id
  JOIN public.sales_opportunities opportunity ON opportunity.id = requirement.opportunity_id
    AND opportunity.customer_id = requirement.customer_id
  LEFT JOIN public.sales_enquiries enquiry ON enquiry.id = opportunity.enquiry_id
    AND enquiry.customer_id = requirement.customer_id
  JOIN public.sales_baseline_approval_requests approval ON approval.baseline_id = baseline.id
    AND approval.requirement_id = requirement.id
  JOIN public.customer_requirement_revisions revision ON revision.id = approval.source_revision_id
    AND revision.requirement_id = requirement.id AND revision.revision_number = baseline.revision_number
  JOIN public.master_specification_versions version ON version.id = approval.master_specification_version_id
  JOIN public.master_specifications specification ON specification.id = version.specification_id
    AND specification.opportunity_id = opportunity.id AND specification.customer_id = requirement.customer_id
  JOIN public.sales_client_baseline_reviews signoff ON signoff.specification_version_id = version.id
    AND signoff.opportunity_id = opportunity.id AND signoff.customer_id = requirement.customer_id
    AND signoff.id::text = baseline.requirement_snapshot #>> '{client_signoff,review_id}'
    AND signoff.signed_at IS NOT NULL
    AND signoff.signed_by = signoff.recipient_user_id
    AND signoff.contact_id::text = baseline.requirement_snapshot #>> '{client_signoff,contact_id}'
    AND signoff.signed_by::text = baseline.requirement_snapshot #>> '{client_signoff,signed_by}'
    AND signoff.signed_at = (baseline.requirement_snapshot #>> '{client_signoff,signed_at}')::timestamptz
  WHERE project.id = p_project AND auth.uid() IS NOT NULL
    AND public.has_permission(auth.uid(), 'projects.view')
    AND public.can_access_department_drive(auth.uid(), project.department_id, project.id)
    AND baseline.requirement_snapshot #>> '{source_revision_id}' = revision.id::text
    AND baseline.requirement_snapshot #>> '{master_specification_version_id}' = version.id::text
$$;
REVOKE ALL ON FUNCTION public.read_project_approved_baseline_source(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.read_project_approved_baseline_source(uuid) TO authenticated;
COMMIT;
