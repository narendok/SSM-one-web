import { useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CalendarPlus, FileSignature, LoaderCircle, MessageSquarePlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { HrApplication, HrInterviewRound, HrOffer } from "@/lib/hr";
import { createInterviewRound, saveOffer, submitInterviewFeedback } from "@/lib/hr.functions";

const OFFER_STATUSES = ["draft", "pending_approval", "approved", "sent", "accepted", "declined", "withdrawn"] as const;

export function CandidateJourneyDialog({ application, interviews, offer, interviewers, open, onOpenChange }: { application: HrApplication | null; interviews: HrInterviewRound[]; offer?: HrOffer; interviewers: Array<{ id: string; display_name: string | null; official_email: string | null }>; open: boolean; onOpenChange: (open: boolean) => void }) {
  const queryClient = useQueryClient();
  const schedule = useServerFn(createInterviewRound);
  const feedback = useServerFn(submitInterviewFeedback);
  const save = useServerFn(saveOffer);
  const submitting = useRef(false);
  const [pending, setPending] = useState<"schedule" | "feedback" | "offer" | null>(null);
  const applicationInterviews = useMemo(
    () => interviews.filter((entry) => entry.application_id === application?.id).sort((left, right) =>
      (left.scheduled_for ?? "9999").localeCompare(right.scheduled_for ?? "9999"),
    ),
    [application?.id, interviews],
  );
  const interviewerNames = new Map(interviewers.map((person) => [
    person.id, person.display_name ?? person.official_email ?? "Employee",
  ]));
  const applicationOffer = application ? offer : undefined;
  const savedOfferStatus = applicationOffer?.status ?? "draft";
  const nextOfferStatuses: Record<string, string[]> = {
    draft: applicationOffer ? ["draft", "pending_approval"] : ["draft"],
    pending_approval: ["draft", "pending_approval", "approved"],
    approved: ["sent", "withdrawn"],
    sent: ["accepted", "declined", "withdrawn"],
  };
  const allowedOfferStatuses = nextOfferStatuses[savedOfferStatus] ?? [];

  const [selectedRound, setSelectedRound] = useState<string>("");

  const feedbackRound = applicationInterviews.find((round) => round.id === selectedRound);
  if (!application) return null;
  const candidateName = application.candidate?.full_name ?? "Candidate";
  const applicationId = application.id;

  async function handleSchedule(formData: FormData) {
    if (submitting.current) return;
    submitting.current = true;
    setPending("schedule");
    try {
      const scheduledFor = String(formData.get("scheduledFor") ?? "");
      await schedule({ data: { applicationId, title: String(formData.get("title") ?? ""), interviewerUserId: String(formData.get("interviewer") ?? ""), scheduledFor: scheduledFor ? new Date(scheduledFor).toISOString() : null, meetingNotes: String(formData.get("notes") ?? "").trim() || null } });
      toast.success("Interview scheduled");
      await queryClient.invalidateQueries({ queryKey: ["hr_recruitment_snapshot"] });
    } catch (error: any) { toast.error(error?.message ?? "Could not schedule the interview."); } finally { submitting.current = false; setPending(null); }
  }

  async function handleFeedback(formData: FormData) {
    if (!feedbackRound || submitting.current) return;
    submitting.current = true;
    setPending("feedback");
    try {
      const rating = String(formData.get("rating") ?? "");
      const receipt = await feedback({ data: { roundId: feedbackRound.id, rating: rating ? Number(rating) : null, recommendation: (String(formData.get("recommendation") ?? "") || null) as "strong_yes" | "yes" | "mixed" | "no" | null, strengths: String(formData.get("strengths") ?? "").trim() || null, concerns: String(formData.get("concerns") ?? "").trim() || null } });
      setSelectedRound("");
      const issues: string[] = [];
      if (!receipt.completed) issues.push("round completion");
      if (!receipt.auditConfirmed) issues.push("activity log");
      try {
        await queryClient.invalidateQueries({ queryKey: ["hr_recruitment_snapshot"] }, { throwOnError: true });
      } catch {
        issues.push("pipeline refresh");
      }
      if (issues.length) {
        toast.warning("Feedback saved for " + feedbackRound.title + ". Check " + issues.join(" and ") +
          " with HR. Do not resubmit feedback.", { duration: Infinity, closeButton: true });
      } else {
        toast.success("Interview feedback saved and round completed");
      }
    } catch (error: any) { toast.error(error?.message ?? "Could not save interview feedback."); } finally { submitting.current = false; setPending(null); }
  }

  async function handleOffer(formData: FormData) {
    if (submitting.current) return;
    submitting.current = true;
    setPending("offer");
    try {
      const annual = String(formData.get("annualCompensation") ?? "");
      await save({ data: { applicationId, status: String(formData.get("status") ?? "draft") as typeof OFFER_STATUSES[number], annualCompensation: annual ? Number(annual) : null, currency: String(formData.get("currency") ?? "INR"), notes: String(formData.get("notes") ?? "").trim() || null } });
      toast.success("Offer updated");
      await queryClient.invalidateQueries({ queryKey: ["hr_recruitment_snapshot"] });
    } catch (error: any) { toast.error(error?.message ?? "Could not save the offer."); } finally { submitting.current = false; setPending(null); }
  }

  return <Dialog open={open} onOpenChange={(next) => { if (!submitting.current) onOpenChange(next); }}><DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto"><DialogHeader><DialogTitle>{candidateName}</DialogTitle><DialogDescription>{application.posting?.title ?? "Candidate journey"} · manage interviews and a controlled offer.</DialogDescription></DialogHeader>
    <Tabs defaultValue="interviews"><TabsList><TabsTrigger value="interviews">Interviews</TabsTrigger><TabsTrigger value="offer">Offer</TabsTrigger></TabsList>
      <TabsContent value="interviews" className="space-y-5"><div className="space-y-2">{applicationInterviews.length ? applicationInterviews.map((round) => <div key={round.id} className="flex items-center justify-between gap-3 rounded-md border p-3"><div><p className="font-medium">{round.title}</p><p className="text-xs text-muted-foreground">{round.scheduled_for ? new Date(round.scheduled_for).toLocaleString() : "Schedule to be confirmed"} · {round.status}</p><p className="text-xs text-muted-foreground">{interviewerNames.get(round.interviewer_user_id) ?? "Interviewer unavailable"}</p></div><Button type="button" variant="outline" size="sm" disabled={pending !== null || ["cancelled", "canceled"].includes(round.status.toLowerCase())} onClick={() => setSelectedRound(round.id)}>Add feedback</Button></div>) : <p className="text-sm text-muted-foreground">No interviews are scheduled yet.</p>}</div>
        <form className="space-y-3 border-t pt-5" onSubmit={(event) => { event.preventDefault(); void handleSchedule(new FormData(event.currentTarget)); }}><div className="flex items-center gap-2"><CalendarPlus className="size-4 text-primary" /><h3 className="font-medium">Schedule interview</h3></div><div className="grid gap-3 sm:grid-cols-2"><div className="space-y-1.5"><Label htmlFor="interview-title">Round title</Label><Input id="interview-title" name="title" required placeholder="Technical interview" /></div><div className="space-y-1.5"><Label>Interviewer</Label><Select name="interviewer" required><SelectTrigger><SelectValue placeholder="Select interviewer" /></SelectTrigger><SelectContent>{interviewers.map((person) => <SelectItem key={person.id} value={person.id}>{person.display_name ?? person.official_email ?? "Employee"}</SelectItem>)}</SelectContent></Select></div><div className="space-y-1.5"><Label htmlFor="scheduled-for">When</Label><Input id="scheduled-for" name="scheduledFor" type="datetime-local" /></div></div><Textarea name="notes" rows={3} placeholder="Meeting context or preparation notes" /><Button disabled={pending !== null}>{pending === "schedule" && <LoaderCircle className="size-4 animate-spin" />} Schedule</Button></form>
        {feedbackRound && <form key={feedbackRound.id} className="space-y-3 rounded-md border p-4" onSubmit={(event) => { event.preventDefault(); void handleFeedback(new FormData(event.currentTarget)); }}><div className="flex items-center gap-2"><MessageSquarePlus className="size-4 text-primary" /><h3 className="font-medium">Interview feedback</h3></div><p className="text-sm text-muted-foreground">{feedbackRound.title} · {feedbackRound.scheduled_for ? new Date(feedbackRound.scheduled_for).toLocaleString() : "Schedule to be confirmed"}</p><div className="grid gap-3 sm:grid-cols-2"><div className="space-y-1.5"><Label htmlFor="rating">Rating</Label><Input id="rating" name="rating" type="number" min="1" max="5" step="0.5" /></div><div className="space-y-1.5"><Label>Recommendation</Label><Select name="recommendation"><SelectTrigger><SelectValue placeholder="Choose" /></SelectTrigger><SelectContent><SelectItem value="strong_yes">Strong yes</SelectItem><SelectItem value="yes">Yes</SelectItem><SelectItem value="mixed">Mixed</SelectItem><SelectItem value="no">No</SelectItem></SelectContent></Select></div></div><Textarea name="strengths" rows={2} placeholder="Strengths" /><Textarea name="concerns" rows={2} placeholder="Concerns" /><Button disabled={pending !== null}>{pending === "feedback" && <LoaderCircle className="size-4 animate-spin" />} Save feedback</Button></form>}</TabsContent>
      <TabsContent value="offer"><form key={savedOfferStatus} className="space-y-4" onSubmit={(event) => { event.preventDefault(); void handleOffer(new FormData(event.currentTarget)); }}><div className="flex items-center gap-2"><FileSignature className="size-4 text-primary" /><h3 className="font-medium">Offer control</h3></div><div className="grid gap-3 sm:grid-cols-3"><div className="space-y-1.5"><Label>State</Label><Select name="status" defaultValue={applicationOffer?.status ?? "draft"}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{OFFER_STATUSES.map((status) => <SelectItem key={status} value={status} disabled={!allowedOfferStatuses.includes(status)}>{status.replace(/_/g, " ")}</SelectItem>)}</SelectContent></Select></div><div className="space-y-1.5"><Label htmlFor="annual-comp">Annual compensation</Label><Input id="annual-comp" name="annualCompensation" type="number" min="0" defaultValue={applicationOffer?.compensation?.annual_compensation ?? ""} /></div><div className="space-y-1.5"><Label htmlFor="currency">Currency</Label><Input id="currency" name="currency" defaultValue={applicationOffer?.compensation?.currency ?? "INR"} /></div></div><Textarea name="notes" rows={6} defaultValue={applicationOffer?.notes ?? ""} placeholder="Offer terms, approvals, and communication notes" /><DialogFooter><Button disabled={pending !== null || !allowedOfferStatuses.length}>{pending === "offer" && <LoaderCircle className="size-4 animate-spin" />} Save offer</Button></DialogFooter></form></TabsContent>
    </Tabs>
  </DialogContent></Dialog>;
}
