import { TaskSourceDetail } from "@/components/tasks/TaskSourceDetail";
import { z } from "zod";
import { createFileRoute } from "@tanstack/react-router";
import { PermissionGate } from "@/components/PermissionGate";
import { Phase9ListPage } from "@/components/phase9/Phase9ListPage";
export const Route = createFileRoute("/_authenticated/qms/capa")({
  validateSearch: (search: Record<string, unknown>): { capa?: string } => ({
    capa: z.string().uuid().optional().parse(search.capa),
  }),
  component: SourceRoute,
});
function CapaList() {
  return (
    <Phase9ListPage
      config={{
        eyebrow: "Quality management",
        title: "CAPA & root cause",
        description:
          "Control containment, root cause, correction, corrective action and effectiveness review before closure.",
        table: "qms_capas",
        columns: [
          { key: "capa_code", label: "CAPA" },
          { key: "title", label: "Title" },
          { key: "status", label: "Status" },
          { key: "target_date", label: "Target date" },
        ],
        inputs: [
          { key: "title", label: "CAPA title", required: true },
          {
            key: "problem_statement",
            label: "Problem statement",
            type: "textarea",
            required: true,
          },
          { key: "containment_action", label: "Containment", type: "textarea" },
          { key: "root_cause_summary", label: "Root cause", type: "textarea" },
          { key: "corrective_action", label: "Corrective action", type: "textarea" },
          { key: "target_date", label: "Target date", type: "date" },
        ],
        createLabel: "Create CAPA",
      }}
    />
  );
}

function SourceRoute() {
  const { capa } = Route.useSearch();
  return capa ? (
    <PermissionGate permission="qms.view">
      <TaskSourceDetail kind="capa" id={capa} />
    </PermissionGate>
  ) : (
    <PermissionGate permission="qms.view">
      <CapaList />
    </PermissionGate>
  );
}
