import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { CreatePostingDialog, CreateRequisitionDialog } from "@/components/hr/RecruitmentDialogs";
import { CandidatePipeline } from "@/components/hr/CandidatePipeline";
import { PermissionGate } from "@/components/PermissionGate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { supabase } from "@/integrations/supabase/client";
import { fetchJobProfiles, fetchOnboardingOverview, fetchRecruitmentSnapshot } from "@/lib/hr";

export const Route = createFileRoute("/_authenticated/hr/recruitment")({
  validateSearch: (search: Record<string, unknown>): { queue?: "interviews" } => ({
    queue: search.queue === "interviews" ? "interviews" : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Recruitment — SSM One" },
      { name: "description", content: "Manage hiring demand, publish openings, and track the recruitment pipeline." },
      { property: "og:title", content: "Recruitment — SSM One" },
      { property: "og:description", content: "Manage hiring demand, publish openings, and track the recruitment pipeline." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: RecruitmentPage,
});

function RecruitmentPage() {
  const { user } = useAuth();
  return (
    <PermissionGate permission="recruitment.manage" fallback={<p className="text-sm text-muted-foreground">You do not have access to recruitment.</p>}>
      {user && <RecruitmentWorkspace key={user.id} actorId={user.id} />}
    </PermissionGate>
  );
}

function RecruitmentWorkspace({ actorId }: { actorId: string }) {
  const { queue } = Route.useSearch();
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [requisitionOpen, setRequisitionOpen] = useState(false);
  const [postingOpen, setPostingOpen] = useState(false);
  const [pipelineOpeningId, setPipelineOpeningId] = useState("all");
  const [postingSource, setPostingSource] = useState<string | null>(null);
  const snapshot = useQuery({ queryKey: ["hr_recruitment_snapshot", actorId], queryFn: fetchRecruitmentSnapshot });
  const onboardingPlans = useQuery({ queryKey: ["hr_onboarding", actorId], queryFn: fetchOnboardingOverview });
  const publication = useMutation({
    mutationFn: async (id: string) => {
      const client = supabase as unknown as {
        rpc(name: "publish_recruitment_posting", args: { p_posting: string }): PromiseLike<{
          data: string | null; error: { message: string } | null;
        }>;
      };
      const { data, error } = await client.rpc("publish_recruitment_posting", { p_posting: id });
      if (error || data !== id) throw new Error(error?.message ?? "Career publication could not be confirmed.");
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["hr_recruitment_snapshot"] });
      toast.success("Career opening published");
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const jobProfiles = useQuery({ queryKey: ["hr_job_profiles", actorId], queryFn: fetchJobProfiles });
  const departments = useQuery({
    queryKey: ["departments", "hr", actorId],
    queryFn: async () => {
      const { data, error } = await supabase.from("departments").select("id,name,code").eq("is_active", true).order("sort_order").order("name");
      if (error) throw error;
      return data ?? [];
    },
  });

  const requisitionsById = new Map(snapshot.data?.requisitions.map((item) => [item.id, item]));
  const pipelineOpening = snapshot.data?.postings.find((posting) => posting.id === pipelineOpeningId);
  const visiblePostings = (snapshot.data?.postings ?? []).filter((posting) => !postingSource || posting.requisition_id === postingSource);
  const postingCounts = new Map<string, number>();
  for (const posting of snapshot.data?.postings ?? []) {
    if (posting.requisition_id) {
      postingCounts.set(posting.requisition_id, (postingCounts.get(posting.requisition_id) ?? 0) + 1);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-sm font-medium text-primary">People operations</p>
          <h1 className="mt-1 text-2xl font-semibold">Recruitment</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Move from hiring need to a published opening without leaving the shared operations workspace.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button disabled={!departments.isSuccess || !jobProfiles.isSuccess} onClick={() => setRequisitionOpen(true)}><Plus className="h-4 w-4" /> New job opening</Button>
          <Button variant="outline" disabled={!snapshot.isSuccess || !departments.isSuccess} onClick={() => setPostingOpen(true)}><Plus className="h-4 w-4" /> Career opening</Button>
        </div>
      </div>

      {departments.isError && <p role="alert" className="text-sm text-muted-foreground">Departments could not be loaded. <Button variant="link" onClick={() => void departments.refetch()}>Retry</Button></p>}
      {jobProfiles.isPending && <p role="status" className="text-sm text-muted-foreground">Loading job profiles…</p>}
      {jobProfiles.isError && <p role="alert" className="text-sm text-muted-foreground">Job profiles could not be loaded. <Button variant="link" disabled={jobProfiles.isFetching} onClick={() => void jobProfiles.refetch()}>Retry job profiles</Button></p>}
      {snapshot.isPending && <p role="status" className="text-sm text-muted-foreground">Loading recruitment records…</p>}
      {snapshot.isError && <p role="alert" className="text-sm text-muted-foreground">Recruitment records could not be loaded. <Button variant="link" onClick={() => void snapshot.refetch()}>Retry</Button></p>}
      <div className={snapshot.isSuccess ? "grid gap-4 xl:grid-cols-2" : "hidden"}>
        <Card>
          <CardHeader>
            <CardTitle>Requisitions</CardTitle>
            <CardDescription>Internal hiring demand before the role goes public.</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Role</TableHead>
                  <TableHead>Department</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Need</TableHead>
                  <TableHead>Review</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {snapshot.data?.requisitions.map((requisition) => (
                  <TableRow key={requisition.id}>
                    <TableCell className="font-medium"><span className="mr-2 font-mono text-xs text-muted-foreground">{requisition.requisition_code ?? "Draft"}</span>{requisition.title}
                      <Button type="button" size="sm" variant="link" className="block h-auto p-0 text-xs" onClick={() => setPostingSource(requisition.id)}>
                        {postingCounts.get(requisition.id) ?? 0} career openings
                      </Button>
                    </TableCell>
                    <TableCell>{requisition.department?.name ?? "—"}</TableCell>
                    <TableCell><Badge variant="outline">{requisition.status}</Badge></TableCell>
                    <TableCell>{requisition.headcount} seat{requisition.headcount > 1 ? "s" : ""}</TableCell>
                    <TableCell>{user && <RequisitionReview
                      id={requisition.id}
                      status={requisition.status}
                      isOwner={user.id === requisition.created_by || user.id === requisition.hiring_manager_user_id}
                      onSaved={() => queryClient.invalidateQueries({ queryKey: ["hr_recruitment_snapshot"] })}
                    />}</TableCell>
                  </TableRow>
                ))}
                {!snapshot.data?.requisitions.length && <TableRow><TableCell colSpan={5} className="py-8 text-center text-muted-foreground">No requisitions yet.</TableCell></TableRow>}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Career openings</CardTitle>
            {postingSource && <div className="text-sm text-muted-foreground">
              {requisitionsById.get(postingSource)?.title ?? "Selected requisition"}{" "}
              <Button type="button" variant="link" size="sm" onClick={() => setPostingSource(null)}>Show all openings</Button>
            </div>}
            <CardDescription>What candidates can already discover on Careers.</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Opening</TableHead>
                  <TableHead>Location</TableHead>
                  <TableHead>Mode</TableHead>
                  <TableHead>State</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visiblePostings.map((posting) => (
                  <TableRow key={posting.id}>
                    <TableCell>
                      <div>
                        <p className="font-medium"><span className="mr-2 font-mono text-xs text-muted-foreground">{posting.job_code ?? "Draft"}</span>{posting.title}</p>
                        {posting.requisition_id && (
                          <p className="text-xs text-muted-foreground">
                            Requisition {requisitionsById.get(posting.requisition_id)?.requisition_code ??
                              requisitionsById.get(posting.requisition_id)?.title ?? "unavailable"}
                          </p>
                        )}
                        {posting.is_published ? (
                          <Link className="text-xs text-primary underline" to="/careers/$slug" params={{ slug: posting.slug }}>
                            View public opening
                          </Link>
                        ) : (
                          <p className="text-xs text-muted-foreground">/careers/{posting.slug}</p>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>{posting.location ?? "—"}</TableCell>
                    <TableCell>{posting.work_mode}</TableCell>
                    <TableCell>
                      <Badge variant={posting.is_published ? "default" : "secondary"}>{posting.is_published ? "Published" : "Draft"}</Badge>
                      <Button type="button" size="sm" variant="link" onClick={() => {
                        setPipelineOpeningId(posting.id);
                        requestAnimationFrame(() => document.getElementById("candidate-pipeline")?.scrollIntoView());
                      }}>View applications</Button>
                      {!posting.is_published && snapshot.data?.requisitions.some((requisition) =>
                        requisition.id === posting.requisition_id && requisition.department_id === posting.department_id &&
                        Boolean(posting.department_id) && ["approved", "open"].includes(requisition.status)
                      ) && (
                        <Button size="sm" variant="outline" className="ml-2" disabled={publication.isPending}
                          onClick={() => publication.mutate(posting.id)}>Publish opening</Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
                {!visiblePostings.length && <TableRow><TableCell colSpan={4} className="py-8 text-center text-muted-foreground">{postingSource ? "No career openings linked to this requisition." : "No openings yet."}</TableCell></TableRow>}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      {onboardingPlans.isError && <p role="alert" className="text-sm text-muted-foreground">Onboarding plans could not be loaded. <Button variant="link" disabled={onboardingPlans.isFetching} onClick={() => void onboardingPlans.refetch()}>Retry onboarding plans</Button></p>}
      {snapshot.isSuccess && <CandidatePipeline reviewFilter={{
        active: queue === "interviews",
        change: active => void navigate({search:{queue:active ? "interviews" : undefined},replace:true}),
      }} openingId={pipelineOpeningId} onOpeningChange={setPipelineOpeningId} selectedOpening={pipelineOpening} applications={snapshot.data?.applications ?? []} interviews={snapshot.data?.interviews ?? []} offers={snapshot.data?.offers ?? []} interviewers={snapshot.data?.employees ?? []} onboardingPlans={onboardingPlans.data ?? []} onboardingPlansReady={onboardingPlans.isSuccess} />}

      <CreateRequisitionDialog
        open={requisitionOpen}
        onOpenChange={setRequisitionOpen}
        departments={departments.data ?? []}
        jobProfiles={jobProfiles.data ?? []}
        onSubmitted={() => {
          void queryClient.invalidateQueries({ queryKey: ["hr_recruitment_snapshot"] });
          void queryClient.invalidateQueries({ queryKey: ["hr_dashboard"] });
        }}
      />
      {postingOpen && <CreatePostingDialog
        initialRequisitionId={postingSource ?? undefined}
        open={postingOpen}
        onOpenChange={setPostingOpen}
        departments={departments.data ?? []}
        requisitions={snapshot.data?.requisitions ?? []}
        onSubmitted={() => {
          void queryClient.invalidateQueries({ queryKey: ["hr_recruitment_snapshot"] });
          void queryClient.invalidateQueries({ queryKey: ["hr_dashboard"] });
        }}
      />}
    </div>
  );
}

function RequisitionReview({ id, status, isOwner, onSaved }: {
  id: string; status: string; isOwner: boolean; onSaved: () => Promise<void>;
}) {
  const [note, setNote] = useState("");
  type Action = "submit" | "approve" | "return";
  const change = useMutation({
    mutationFn: async (action: Action) => {
      const client = supabase as unknown as {
        rpc(name: "advance_recruitment_requisition", args: {
          p_requisition: string; p_action: Action; p_note: string;
        }): PromiseLike<{ data: string | null; error: { message: string } | null }>;
      };
      const { data, error } = await client.rpc("advance_recruitment_requisition", {
        p_requisition: id, p_action: action, p_note: note.trim(),
      });
      if (error || !data) throw new Error(error?.message ?? "The requisition decision could not be confirmed.");
    },
    onSuccess: async () => {
      setNote("");
      await onSaved();
      toast.success("Requisition review updated");
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const canSubmit = isOwner && status === "draft";
  const canReview = !isOwner && status === "pending_approval";
  if (!canSubmit && !canReview) return null;
  return (
    <div className="min-w-40 space-y-2">
      <Input aria-label="Requisition review note" placeholder="Review note" maxLength={2000}
        value={note} onChange={(event) => setNote(event.target.value)} disabled={change.isPending} />
      <div className="flex flex-wrap gap-1">
        {canSubmit && <Button size="sm" disabled={!note.trim() || change.isPending} onClick={() => change.mutate("submit")}>Submit for review</Button>}
        {canReview && <>
          <Button size="sm" disabled={!note.trim() || change.isPending} onClick={() => change.mutate("approve")}>Approve</Button>
          <Button size="sm" variant="outline" disabled={!note.trim() || change.isPending} onClick={() => change.mutate("return")}>Return</Button>
        </>}
      </div>
    </div>
  );
}
