export const phase9WritePermissions = {
  qms_quality_objectives: "qms.edit",
  qms_kpis: "qms.edit",
  qms_kpi_formula_versions: "qms.edit",
  qms_kpi_snapshots: "qms.edit",
  qms_risks: "qms.edit",
  qms_contingency_plans: "qms.edit",
  qms_contingency_tests: "qms.edit",
  qms_audits: "qms.edit",
  qms_audit_findings: "qms.edit",
  qms_capas: "qms.edit",
  qms_improvements: "qms.edit",
  qms_lessons_learned: "qms.edit",
  qms_management_reviews: "qms.edit",
  qms_retention_policies: "qms.edit",
  customer_complaints: "customer_service.edit",
  customer_warranty_claims: "customer_service.edit",
  customer_returns: "customer_service.edit",
  customer_field_failures: "customer_service.edit",
  customer_satisfaction_surveys: "customer_service.edit",
} as const;

export type Phase9Table = keyof typeof phase9WritePermissions;
