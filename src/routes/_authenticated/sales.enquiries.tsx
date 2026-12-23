import { projectSalesSource } from "@/lib/opportunity-project";
import { SalesEnquiryWithSettings } from "@/components/sales/SalesEnquiryWithSettings";
import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { PermissionGate, usePermission } from "@/components/PermissionGate";
import { EnquiriesWorkspace } from "@/components/sales/EnquiriesWorkspace";
import { EnquiryDetail } from "@/components/sales/EnquiryDetail";
import { OpportunityDialog } from "@/components/sales/SalesIntakeDialogs";
import { LinkedOpportunity, ProposalDetail } from "@/routes/_authenticated/sales";
import type { MasterSpecificationSummary, SalesEnquiry, SalesOpportunity } from "@/lib/sales";
import { salesOverviewQueryOptions } from "@/lib/sales-overview-query";
import { useAuth } from "@/hooks/useAuth";

export const Route = createFileRoute("/_authenticated/sales/enquiries")({
  validateSearch: (search: Record<string, unknown>): { fromProject?: string } =>
    typeof search.fromProject === "string" && /^[a-z0-9-]{1,80}$/i.test(search.fromProject)
      ? { fromProject: search.fromProject } : {},
  head: () => ({
    meta: [
      { title: "Enquiries & Opportunities — SSM One" },
      { name: "description", content: "Authorised sales enquiries and opportunities for SSM One." },
      { property: "og:title", content: "Enquiries & Opportunities — SSM One" },
      {
        property: "og:description",
        content: "Authorised sales enquiries and opportunities for SSM One.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: EnquiriesPage,
});

function EnquiriesPage() {
  const { user } = useAuth();
  const { fromProject } = Route.useSearch();
  const navigate = Route.useNavigate();
  const canViewSales = usePermission("sales.view");
  const canManageSales = usePermission("sales.manage");
  const sales = useQuery({
    ...salesOverviewQueryOptions(user?.id ?? null),
    enabled: Boolean(user?.id && canViewSales),
    refetchOnMount: fromProject ? "always" : true,
  });
  const sourceReady = Boolean(fromProject && sales.isSuccess && sales.isFetchedAfterMount);
  const linked = sourceReady && fromProject && sales.data ? projectSalesSource(fromProject, sales.data) : null;
  const clearSource = () => void navigate({ search: {}, replace: true });
  const [newEnquiryOpen, setNewEnquiryOpen] = useState(false);
  const [newProposalOpen, setNewProposalOpen] = useState(false);
  const [proposalSource, setProposalSource] = useState<SalesEnquiry | null>(null);
  const [selectedEnquiryId, setSelectedEnquiryId] = useState<string | null>(null);
  const [opportunityView, setOpportunityView] = useState<"overview" | "feasibility" | "handover">(
    "overview",
  );
  const [opportunityDetail, setOpportunityDetail] = useState<SalesOpportunity | null>(null);
  const [specificationDetail, setSpecificationDetail] = useState<{
    opportunity: SalesOpportunity;
    specification: MasterSpecificationSummary;
  } | null>(null);
  const selected = opportunityDetail ?? linked;
  return (
    <PermissionGate permission="sales.view">
      {fromProject && !opportunityDetail && !linked && !sales.isError && (
        sourceReady ? (
          <div role="alert" className="rounded-md border p-3 text-sm">
            The project’s Sales handover could not be verified in your available records.{" "}
            <button type="button" className="underline" onClick={clearSource}>Dismiss</button>
          </div>
        ) : <p role="status">Checking the project’s Sales handover…</p>
      )}
      {sales.isError && (
        <div role="alert" className="rounded-md border p-3 text-sm text-destructive">
          Sales records could not be refreshed. {sales.data ? "Showing the last loaded records." : "The register is unavailable."}{" "}
          <button type="button" className="underline" disabled={sales.isFetching} onClick={() => void sales.refetch()}>
            Retry refresh
          </button>
        </div>
      )}
      {(sales.data || !sales.isError) && <EnquiriesWorkspace
        specifications={sales.data?.masterSpecifications ?? []}
        enquiries={sales.data?.enquiries ?? []}
        opportunities={sales.data?.opportunities ?? []}
        requirements={sales.data?.requirements ?? []}
        reviews={sales.data?.enquiryReviews ?? sales.data?.feasibilityReviews ?? []}
        onNew={() => setNewEnquiryOpen(true)}
        onNewProposal={() => { setProposalSource(null); setNewProposalOpen(true); }}
        onOpenEnquiry={(item) => setSelectedEnquiryId(item.id)}
        onOpenOpportunity={(item) => {
          setOpportunityView("overview");
          setOpportunityDetail(item);
        }}
        onOpenAnalysis={(item) => {
          setOpportunityView("feasibility");
          setOpportunityDetail(item);
        }}
        onShareOpportunity={(item) => {
          setOpportunityView("handover");
          setOpportunityDetail(item);
        }}
      />}
      <SalesEnquiryWithSettings key={user?.id} actor={user?.id}
        open={newEnquiryOpen}
          onSaved={setSelectedEnquiryId}
        onOpenChange={setNewEnquiryOpen}
        customers={sales.data?.customers ?? []}
        contacts={sales.data?.contacts ?? []}
        employees={sales.data?.employees ?? []}
      />
      {newProposalOpen && <OpportunityDialog actor={user?.id} onVerified={item => { setOpportunityView("feasibility"); setOpportunityDetail(item); }} onDemoSaved={item => { setOpportunityView("overview"); setOpportunityDetail(item); }} key={JSON.stringify([user?.id, proposalSource?.id])}
        sourceEnquiry={proposalSource}
        open={newProposalOpen}
        onOpenChange={setNewProposalOpen}
        customers={sales.data?.customers ?? []}
        contacts={sales.data?.contacts ?? []}
        enquiries={sales.data?.enquiries ?? []}
      />}
      <EnquiryDetail actorId={user?.id} canEdit={Boolean(canManageSales)} customers={sales.data?.customers} onLinked={() => void sales.refetch()}
        enquiry={sales.data?.enquiries.find((item) => item.id === selectedEnquiryId) ?? null}
        linkedOpportunities={sales.data?.opportunities.filter((item) => item.enquiry_id === selectedEnquiryId) ?? []}
        onStartProposal={canManageSales ? (enquiry) => {
          setSelectedEnquiryId(null);
          setProposalSource(enquiry);
          setNewProposalOpen(true);
        } : undefined}
        onOpenOpportunity={(opportunity) => {
          setSelectedEnquiryId(null);
          setOpportunityView("overview");
          setOpportunityDetail(opportunity);
        }}
        onOpenChange={(open) => !open && setSelectedEnquiryId(null)}
      />
      {selected && <LinkedOpportunity
        key={JSON.stringify([user?.id, selected.id])}
        opportunityId={selected.id}
        opportunityView={opportunityDetail ? opportunityView : "overview"}
        onClose={() => { setOpportunityDetail(null); if (fromProject) clearSource(); }}
        setSelectedEnquiryId={setSelectedEnquiryId}
        setSpecificationDetail={setSpecificationDetail}
      />}
      <ProposalDetail
        detail={specificationDetail}
        requirements={sales.data?.requirements ?? []}
        onOpenChange={(open) => !open && setSpecificationDetail(null)}
        actorId={user?.id ?? null}
      />
    </PermissionGate>
  );
}
