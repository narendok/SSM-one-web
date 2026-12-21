import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ExternalLink, FileText, LoaderCircle, UserPlus, Workflow } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getCandidateResumeUrl, updateApplicationPipeline } from "@/lib/hr.functions";
import type { HrApplication, HrInterviewRound, HrOffer } from "@/lib/hr";
import { CandidateJourneyDialog } from "@/components/hr/CandidateJourneyDialog";
import { StartEmployeeOnboardingDialog } from "@/components/hr/StartEmployeeOnboardingDialog";

const STAGES = ["applied", "screening", "assessment", "interview", "offer", "hired", "rejected", "withdrawn"] as const;
const TERMINAL_STATUSES = new Set(["hired", "rejected", "withdrawn"]);

function displayLabel(value: string) {
  return value.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function suggestedStatus(stage: string, currentStatus: string) {
  return TERMINAL_STATUSES.has(stage) ? stage : TERMINAL_STATUSES.has(currentStatus) ? "active" : currentStatus;
}

export function CandidatePipeline({ applications, interviews, offers, interviewers, selectedOpening, openingId, onOpeningChange, onboardingPlans = [], onboardingPlansReady = true }: { applications: HrApplication[]; interviews: HrInterviewRound[]; offers: HrOffer[]; selectedOpening?: { id: string; title: string }; openingId: string; onOpeningChange: (id: string) => void; interviewers: Array<{ id: string; user_id?: string | null; display_name: string | null; official_email: string | null }>; onboardingPlans?: import("@/lib/hr").HrOnboardingPlan[]; onboardingPlansReady?: boolean }) {
  const queryClient = useQueryClient();
  const updatePipeline = useServerFn(updateApplicationPipeline);
  const getResumeUrl = useServerFn(getCandidateResumeUrl);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const updating = useRef(false);
  const [openingResumeId, setOpeningResumeId] = useState<string | null>(null);
  const [journeyId, setJourneyId] = useState<string | null>(null);
  const journeyApplication = applications.find((item) => item.id === journeyId) ?? null;
  const [onboardingId, setOnboardingId] = useState<string | null>(null);
  const onboardingApplication = applications.find((item) => item.id === onboardingId && item.stage === "hired" && item.status === "hired" && offers.some((offer) => offer.application_id === item.id && offer.status === "accepted")) ?? null;

  const openings = new Map(applications.flatMap(({ posting }) => posting ? [[posting.id, posting.title] as const] : []));
  if (selectedOpening) openings.set(selectedOpening.id, selectedOpening.title);
  const activeOpening = openings.has(openingId) ? openingId : "all";
  const visibleApplications = activeOpening === "all"
    ? applications
    : applications.filter(({ posting }) => posting?.id === activeOpening);

  async function changeStage(application: HrApplication, stage: string) {
    if (updating.current || stage === application.stage) return;
    updating.current = true;
    const status = suggestedStatus(stage, application.status);
    setUpdatingId(application.id);
    try {
      await updatePipeline({ data: { applicationId: application.id, stage, status } });
    } catch (error: unknown) {
      void queryClient.invalidateQueries({ queryKey: ["hr_recruitment_snapshot"] });
      toast.error(error instanceof Error ? error.message : "Could not update the candidate stage.");
      updating.current = false;
      setUpdatingId(null);
      return;
    }
    try {
      await queryClient.invalidateQueries({ queryKey: ["hr_recruitment_snapshot"] }, { throwOnError: true });
      toast.success(`Moved ${application.candidate?.full_name ?? "candidate"} to ${displayLabel(stage)}`);
    } catch {
      toast.error("Candidate stage saved, but the pipeline could not be refreshed.", {
        action: {
          label: "Retry refresh",
          onClick: () => void queryClient.invalidateQueries({ queryKey: ["hr_recruitment_snapshot"] }),
        },
      });
    } finally {
      updating.current = false;
      setUpdatingId(null);
    }
  }

  async function openResume(candidateId: string) {
    setOpeningResumeId(candidateId);
    try {
      const { url } = await getResumeUrl({ data: { candidateId } });
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (error: any) {
      toast.error(error?.message ?? "Could not open this resume.");
    } finally {
      setOpeningResumeId(null);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Candidate pipeline</CardTitle>
        <CardDescription>Review applications and move candidates through the human-reviewed hiring journey.</CardDescription>
      </CardHeader>
      <CardContent>
        {openings.size > 0 && (
          <label className="mb-4 grid max-w-sm gap-1 text-sm">
            Filter by opening
            <select className="h-9 rounded border bg-background px-2" value={activeOpening} onChange={(event) => onOpeningChange(event.target.value)}>
              <option value="all">All openings</option>
              {[...openings].map(([id, title]) => <option key={id} value={id}>{title}</option>)}
            </select>
          </label>
        )}
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Candidate</TableHead>
                <TableHead>Opening</TableHead>
                <TableHead>Applied</TableHead>
                <TableHead>Stage</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibleApplications.map((application) => {
                const candidate = application.candidate;
                const canOpenResume = Boolean(candidate && candidate.resume_storage_path);
                const offer = offers.find((item) => item.application_id === application.id);
                const canStartOnboarding = application.stage === "hired" && application.status === "hired" && offer?.status === "accepted";
                return (
                  <TableRow key={application.id}>
                    <TableCell>
                      <div>
                        <p className="font-medium">{candidate?.full_name ?? "Unknown candidate"}</p>
                        <p className="text-xs text-muted-foreground">{candidate?.email ?? "No email"}</p>
                      </div>
                    </TableCell>
                    <TableCell>{application.posting?.title ?? "—"}</TableCell>
                    <TableCell>{new Date(application.submitted_at).toLocaleDateString()}</TableCell>
                    <TableCell>
                      <Select value={application.stage} onValueChange={(stage) => void changeStage(application, stage)} disabled={updatingId !== null || TERMINAL_STATUSES.has(application.status) || TERMINAL_STATUSES.has(application.stage)}>
                        <SelectTrigger className="w-[144px]"><SelectValue /></SelectTrigger>
                        <SelectContent>{STAGES.map((stage) => <SelectItem key={stage} value={stage} disabled={stage === "hired" && offer?.status !== "accepted"}>{displayLabel(stage)}</SelectItem>)}</SelectContent>
                      </Select>
                    </TableCell>
                    <TableCell><Badge variant={application.status === "active" ? "secondary" : "outline"}>{displayLabel(application.status)}</Badge></TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-2">
                        <Button variant="outline" size="sm" onClick={() => setJourneyId(application.id)}><Workflow className="h-4 w-4" /><span className="sr-only">Manage interviews and offer for {candidate?.full_name ?? "candidate"}</span></Button>
                          {canStartOnboarding ? <Button variant="outline" size="sm" disabled={!onboardingPlansReady} onClick={() => setOnboardingId(application.id)}><UserPlus className="h-4 w-4" /><span className="sr-only">Create employee and start onboarding for {candidate?.full_name ?? "candidate"}</span></Button> : null}
                        {canOpenResume && candidate ? (
                          <Button variant="outline" size="sm" onClick={() => void openResume(candidate.id)} disabled={openingResumeId === candidate.id}>
                            {openingResumeId === candidate.id ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}
                            <span className="sr-only">Open resume for {candidate.full_name}</span><ExternalLink className="h-3.5 w-3.5" />
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
              {!visibleApplications.length && <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">{activeOpening === "all" ? "No applications yet." : "No applications for this opening."}</TableCell></TableRow>}
            </TableBody>
          </Table>
        </div>
      </CardContent>
      <CandidateJourneyDialog key={journeyId ?? "closed"} application={journeyApplication} interviews={interviews} offer={offers.find((offer) => offer.application_id === journeyApplication?.id)} interviewers={interviewers} open={Boolean(journeyApplication)} onOpenChange={(open) => { if (!open) setJourneyId(null); }} />
      <StartEmployeeOnboardingDialog key={onboardingApplication?.id ?? "closed"} application={onboardingApplication} plans={onboardingPlans} reportingManagers={interviewers} open={onboardingPlansReady && Boolean(onboardingApplication)} onOpenChange={(open) => { if (!open) setOnboardingId(null); }} />
    </Card>
  );
}