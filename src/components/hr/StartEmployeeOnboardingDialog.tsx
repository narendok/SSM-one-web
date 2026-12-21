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
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);
  const [saved, setSaved] = useState<{ id: string; invitationStatus: string; existing: boolean } | null>(null);
  if (!application) return null;
  const activeApplication = application;
  const applicablePlans = plans.filter((plan) => {
    const departmentId = plan.department_id ?? plan.department?.id;
    return plan.is_active && (!departmentId || departmentId === activeApplication.posting?.department_id);
  });
  const fullName = activeApplication.candidate?.full_name ?? "New employee";

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || saved) return;
    submitting.current = true;
    setPending(true);
    const form = new FormData(event.currentTarget);
    try {
      const result = await launch({ data: {
        applicationId: activeApplication.id,
        planId: String(form.get("planId") ?? "") || null,
        officialEmail: String(form.get("officialEmail") ?? ""),
        designation: String(form.get("designation") ?? "").trim() || null,
        departmentId: null,
        reportingManagerUserId: String(form.get("reportingManager") ?? "") || null,
        startDate: String(form.get("startDate") ?? "") || null,
        welcomeKitRequired: form.get("welcome-kit") === "on",
      } });
      toast.success(result.existing ? "Existing onboarding loaded" : "Employee profile and onboarding created");
      setSaved({ id: result.onboardingId, invitationStatus: result.invitationStatus, existing: result.existing });
      await Promise.all([queryClient.invalidateQueries({ queryKey: ["hr_recruitment_snapshot"] }), queryClient.invalidateQueries({ queryKey: ["hr_employee_onboarding"] })]);
    } catch (error: any) { toast.error(error?.message ?? "Could not begin employee onboarding."); } finally { submitting.current = false; setPending(false); }
  }

  const changeOpen = (next: boolean) => {
    if (next || !submitting.current) onOpenChange(next);
  };

  if (saved) {
    return <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{saved.existing ? "Existing onboarding" : "Onboarding created"}</DialogTitle>
          <DialogDescription>
            {saved.invitationStatus === "pending" ? "Checklist saved. The employee invitation or account link is pending."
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

  return <Dialog open={open} onOpenChange={changeOpen}><DialogContent><DialogHeader><DialogTitle>Create employee and begin onboarding</DialogTitle><DialogDescription>{fullName} will receive access only after their invitation is accepted.</DialogDescription></DialogHeader><form className="space-y-4" onSubmit={submit}><div className="grid gap-3 sm:grid-cols-2"><div className="space-y-1.5"><Label>Employee code</Label><Input disabled value="Generated on save" /></div><div className="space-y-1.5"><Label htmlFor="official-email">Official email</Label><Input id="official-email" name="officialEmail" type="email" required defaultValue={activeApplication.candidate?.email ?? ""} /></div></div>{applicablePlans.length ? <div className="space-y-1.5"><Label>Onboarding plan</Label><Select name="planId"><SelectTrigger><SelectValue placeholder="No plan selected" /></SelectTrigger><SelectContent>{applicablePlans.map((plan) => <SelectItem key={plan.id} value={plan.id}>{plan.name}</SelectItem>)}</SelectContent></Select></div> : null}<div className="space-y-1.5"><Label htmlFor="onboarding-manager">Reporting manager</Label><select id="onboarding-manager" name="reportingManager" className="h-9 w-full rounded-md border bg-background px-3 text-sm"><option value="">Assign later</option>{reportingManagers.filter((manager) => manager.user_id).map((manager) => <option key={manager.user_id} value={manager.user_id ?? ""}>{manager.display_name || manager.official_email || "Employee"}</option>)}</select></div><div className="space-y-1.5"><Label htmlFor="designation">Designation</Label><Input id="designation" name="designation" placeholder="Design engineer" /></div><div className="space-y-1.5"><Label htmlFor="start-date">Joining date</Label><Input id="start-date" name="startDate" type="date" /></div><div className="flex items-center gap-2"><Checkbox id="welcome-kit" name="welcome-kit" /><Label htmlFor="welcome-kit">Prepare a welcome kit</Label></div><DialogFooter><Button disabled={pending}>{pending ? <LoaderCircle className="size-4 animate-spin" /> : <UserPlus className="size-4" />} Create and invite</Button></DialogFooter></form></DialogContent></Dialog>;
}