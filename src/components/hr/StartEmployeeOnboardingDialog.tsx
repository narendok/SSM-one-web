import { provisioningReview } from "@/lib/hr-provisioning";
import { Link } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { LoaderCircle, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { launchEmployeeOnboarding } from "@/lib/hr.functions";
import type { HrApplication, HrOnboardingPlan } from "@/lib/hr";

export function StartEmployeeOnboardingDialog({ application, plans, reportingManagers = [], open, onOpenChange }: { application: HrApplication | null; plans: HrOnboardingPlan[]; reportingManagers?: Array<{ user_id?: string | null; display_name: string | null; official_email: string | null }>; open: boolean; onOpenChange: (open: boolean) => void }) {
  const launch = useServerFn(launchEmployeeOnboarding);
  const queryClient = useQueryClient();
  const [planId, setPlanId] = useState("");
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);
  const [saved, setSaved] = useState<{ id: string; invitationStatus: string; existing: boolean; checklistIncomplete: boolean } | null>(null);
  if (!application) return null;
  const activeApplication = application;
  const applicablePlans = plans.filter((plan) => {
    const departmentId = plan.department_id ?? plan.department?.id;
    return plan.is_active && (!departmentId || departmentId === activeApplication.posting?.department_id);
  });
  const selectedPlan = applicablePlans.find((plan) => plan.id === planId);
  const fullName = activeApplication.candidate?.full_name ?? "New employee";

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || saved || (planId && !selectedPlan)) return;
    submitting.current = true;
    setPending(true);
    const form = new FormData(event.currentTarget);
    try {
      const result = await launch({ data: {
        applicationId: activeApplication.id,
        planId: selectedPlan?.id ?? null,
        officialEmail: String(form.get("officialEmail") ?? ""),
        designation: String(form.get("designation") ?? "").trim() || null,
        departmentId: null,
        reportingManagerUserId: String(form.get("reportingManager") ?? "") || null,
        startDate: String(form.get("startDate") ?? "") || null,
        welcomeKitRequired: form.get("welcome-kit") === "on",
      } });
      const checklistIncomplete = "checklistIncomplete" in result && result.checklistIncomplete === true;
      if (checklistIncomplete) toast.error("Employee setup was saved, but checklist creation could not be confirmed.");
      else toast.success(result.existing ? "Existing onboarding loaded" : "Employee profile and onboarding created");
      setSaved({ id: result.onboardingId, invitationStatus: result.invitationStatus, existing: result.existing, checklistIncomplete });
      await Promise.all([queryClient.invalidateQueries({ queryKey: ["hr_recruitment_snapshot"] }), queryClient.invalidateQueries({ queryKey: ["hr_employee_onboarding"] }), queryClient.invalidateQueries({ queryKey: ["hr_onboarding"] }), queryClient.invalidateQueries({ queryKey: ["hr_dashboard"] })]);
    } catch (error: any) { toast.error(error?.message ?? "Could not begin employee onboarding."); } finally { submitting.current = false; setPending(false); }
  }

  const changeOpen = (next: boolean) => {
    if (next || !submitting.current) onOpenChange(next);
  };

  if (saved) {
    return <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{saved.checklistIncomplete ? "Onboarding checklist requires review" : saved.existing ? "Existing onboarding" : "Onboarding created"}</DialogTitle>
          <DialogDescription>
            {saved.checklistIncomplete ? "The employee and onboarding records exist. Open the saved onboarding to review the checklist before proceeding."
              : saved.invitationStatus === "pending" ? "Checklist saved. The employee invitation or account link is pending."
              : saved.invitationStatus === "sent" ? "Checklist saved and employee invitation sent."
                : "Checklist saved and employee account linked."}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Done</Button>
          <Button asChild><Link to="/hr/onboarding" search={{ onboarding: saved.id }} onClick={() => onOpenChange(false)}>Open onboarding</Link></Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>;
  }

  return <Dialog open={open} onOpenChange={changeOpen}><DialogContent className="max-h-[90dvh] overflow-y-auto"><DialogHeader><DialogTitle>Create employee and begin onboarding</DialogTitle><DialogDescription>{fullName} will receive access only after their invitation is accepted.</DialogDescription></DialogHeader><form className="space-y-4" onSubmit={submit}><div className="grid gap-3 sm:grid-cols-2"><div className="space-y-1.5"><Label>Employee code</Label><Input disabled value="Generated on save" /></div><div className="space-y-1.5"><Label htmlFor="official-email">Official email</Label><Input id="official-email" name="officialEmail" type="email" required defaultValue={activeApplication.candidate?.email ?? ""} /></div></div>{applicablePlans.length ? <div className="space-y-1.5"><Label>Onboarding plan</Label><Select value={planId || "__none"} onValueChange={(value) => setPlanId(value === "__none" ? "" : value)}><SelectTrigger aria-label="Onboarding plan"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="__none">No plan selected</SelectItem>{applicablePlans.map((plan) => <SelectItem key={plan.id} value={plan.id}>{plan.name}</SelectItem>)}</SelectContent></Select>
{selectedPlan && <details className="rounded border p-2 text-sm">
  <summary>Checklist preview ({selectedPlan.items?.length ?? 0} {selectedPlan.items?.length === 1 ? "step" : "steps"})</summary>
  <ul className="mt-1 space-y-1">
    {selectedPlan.items?.map((item) => (
      <li key={item.id}>{item.title} · {item.owner_kind} · day {item.due_offset_days}{item.is_required ? " · required" : ""}</li>
    ))}
  </ul>
</details>}
</div> : null}
{planId && !selectedPlan && <p role="alert" className="text-sm">The selected plan is unavailable. Choose a different plan or reopen the form.</p>}<div className="space-y-1.5"><details className="rounded-md border p-3 text-sm">
  <summary className="cursor-pointer font-medium">Required HR reviews · Assets, PPE and skills</summary>
  {provisioningReview(activeApplication.posting?.department?.code).map(step =>
    <div key={step.title} className="mt-3"><strong>{step.title}</strong><p>{step.description}</p></div>)}
</details><Label htmlFor="onboarding-manager">Reporting manager</Label><select id="onboarding-manager" name="reportingManager" className="h-9 w-full rounded-md border bg-background px-3 text-sm"><option value="">Assign later</option>{reportingManagers.filter((manager) => manager.user_id).map((manager) => <option key={manager.user_id} value={manager.user_id ?? ""}>{manager.display_name || manager.official_email || "Employee"}</option>)}</select></div><div className="space-y-1.5"><Label htmlFor="designation">Designation</Label><Input id="designation" name="designation" placeholder="Design engineer" /></div><div className="space-y-1.5"><Label htmlFor="start-date">Joining date</Label><Input id="start-date" name="startDate" type="date" /></div><div className="flex items-center gap-2"><Checkbox id="welcome-kit" name="welcome-kit" /><Label htmlFor="welcome-kit">Prepare a welcome kit</Label></div><DialogFooter><Button disabled={pending || Boolean(planId && !selectedPlan)}>{pending ? <LoaderCircle className="size-4 animate-spin" /> : <UserPlus className="size-4" />} Create and invite</Button></DialogFooter></form></DialogContent></Dialog>;
}