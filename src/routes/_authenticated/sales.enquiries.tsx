import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { PermissionGate } from "@/components/PermissionGate";
import { EnquiriesWorkspace } from "@/components/sales/EnquiriesWorkspace";
import { EnquiryDetail } from "@/components/sales/EnquiryDetail";
import { OpportunityDetail } from "@/components/sales/OpportunityDetail";
import { EnquiryDialog, OpportunityDialog } from "@/components/sales/SalesIntakeDialogs";
import { ProposalDetail } from "@/routes/_authenticated/sales";
import type { MasterSpecificationSummary, SalesOpportunity } from "@/lib/sales";
import { salesOverviewQueryOptions } from "@/lib/sales-overview-query";
import { useAuth } from "@/hooks/useAuth";

export const Route = createFileRoute("/_authenticated/sales/enquiries")({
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
  const sales = useQuery(salesOverviewQueryOptions(user?.id ?? null));
  const [newEnquiryOpen, setNewEnquiryOpen] = useState(false);
  const [newProposalOpen, setNewProposalOpen] = useState(false);
  const [selectedEnquiryId, setSelectedEnquiryId] = useState<string | null>(null);
  const [opportunityView, setOpportunityView] = useState<"overview" | "feasibility" | "handover">(
    "overview",
  );
  const [opportunityDetail, setOpportunityDetail] = useState<SalesOpportunity | null>(null);
  const [specificationDetail, setSpecificationDetail] = useState<{
    opportunity: SalesOpportunity;
    specification: MasterSpecificationSummary;
  } | null>(null);
  const selectedSpecification =
    sales.data?.masterSpecifications.find(
      (item) => item.opportunity_id === opportunityDetail?.id,
    ) ?? null;
  const startBaseline = opportunityDetail
    ? sales.data?.baselines.find(
        (baseline) =>
          baseline.status === "active" &&
          sales.data?.requirements.some(
            (requirement) =>
              requirement.id === baseline.requirement_id &&
              requirement.opportunity_id === opportunityDetail.id &&
              requirement.current_revision === baseline.revision_number,
          ),
      )
    : null;
  return (
    <PermissionGate permission="sales.view">
      <EnquiriesWorkspace
        enquiries={sales.data?.enquiries ?? []}
        opportunities={sales.data?.opportunities ?? []}
        requirements={sales.data?.requirements ?? []}
        reviews={sales.data?.feasibilityReviews ?? []}
        onNew={() => setNewEnquiryOpen(true)}
        onNewProposal={() => setNewProposalOpen(true)}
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
      />
      <EnquiryDialog
        open={newEnquiryOpen}
          onSaved={setSelectedEnquiryId}
        onOpenChange={setNewEnquiryOpen}
        customers={sales.data?.customers ?? []}
        contacts={sales.data?.contacts ?? []}
        employees={sales.data?.employees ?? []}
      />
      <OpportunityDialog
        open={newProposalOpen}
        onOpenChange={setNewProposalOpen}
        customers={sales.data?.customers ?? []}
        contacts={sales.data?.contacts ?? []}
        enquiries={sales.data?.enquiries ?? []}
      />
      <EnquiryDetail
        enquiry={sales.data?.enquiries.find((item) => item.id === selectedEnquiryId) ?? null}
        departments={sales.data?.departments ?? []}
        linkedOpportunity={
          sales.data?.opportunities.find((opportunity) => opportunity.enquiry_id === selectedEnquiryId) ??
          null
        }
        onOpenOpportunity={(opportunity) => {
          setSelectedEnquiryId(null);
          setOpportunityView("overview");
          setOpportunityDetail(opportunity);
        }}
        onOpenChange={(open) => !open && setSelectedEnquiryId(null)}
      />
      <OpportunityDetail
        actorId={user?.id}
        startBaseline={startBaseline}
        initialView={opportunityView}
        opportunity={opportunityDetail}
        specification={selectedSpecification}
        requirements={sales.data?.requirements ?? []}
        reviews={sales.data?.feasibilityReviews ?? []}
        departments={sales.data?.departments ?? []}
        employees={sales.data?.employees ?? []}
        feasibilityProvenance={
          sales.data?.feasibilityProvenance ?? {
            available: false,
            error: "Feasibility source records are unavailable.",
          }
        }
        onViewSpecification={() => {
          if (opportunityDetail && selectedSpecification) {
            setOpportunityDetail(null);
            setSpecificationDetail({
              opportunity: opportunityDetail,
              specification: selectedSpecification,
            });
          }
        }}
        onOpenChange={(open) => !open && setOpportunityDetail(null)}
      />
      <ProposalDetail
        detail={specificationDetail}
        requirements={sales.data?.requirements ?? []}
        onOpenChange={(open) => !open && setSpecificationDetail(null)}
        actorId={user?.id ?? null}
      />
    </PermissionGate>
  );
}
