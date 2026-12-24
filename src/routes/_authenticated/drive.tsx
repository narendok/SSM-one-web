import { PolicyPreview } from "@/components/drive/PolicyPreview";
import { createFileRoute } from "@tanstack/react-router";
import { DriveBrowser } from "@/components/drive/DriveBrowser";

export const Route = createFileRoute("/_authenticated/drive")({
  validateSearch: (search: Record<string, unknown>) => {
    const result: { policy?: string; node?: string; department?: string; sourceBound?: boolean } = {};
    if (typeof search.node === "string") result.node = search.node;
    if (typeof search.department === "string") result.department = search.department;
    if (search.sourceBound === true) result.sourceBound = true;
    if ("policy" in search) result.policy = typeof search.policy === "string" ? search.policy : "";
    return result;
  },
  head: () => ({
    meta: [
      { title: "Drive — PartsBench document vault" },
      {
        name: "description",
        content: "Project files, gerbers, firmware, CAD models and the PPAP audit package in one place.",
      },
      { property: "og:title", content: "Drive — PartsBench document vault" },
      {
        property: "og:description",
        content: "Project files, gerbers, firmware, CAD models and the PPAP audit package in one place.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DrivePage,
});

function DrivePage() {
  const { node, department, sourceBound, policy } = Route.useSearch();
  if (policy !== undefined) return <PolicyPreview key={policy + node} policyId={policy} nodeId={node} />;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">Drive</h1>
        <p className="text-sm text-muted-foreground">
          Browse the existing controlled project and department folder hierarchy available to your account.
        </p>
      </div>
      <DriveBrowser initialNodeId={node} departmentId={department} restrictedFolderId={sourceBound && node ? node : null} />
    </div>
  );
}
