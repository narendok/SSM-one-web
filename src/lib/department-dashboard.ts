import { orderQueues, reviewStatuses, type PurchaseQueue } from "./purchase-queues";
import { workspaceForDepartment } from "./department-workspace-navigation";
import { activeComplaintStates, complaintDay, noRecordedResponse, type DashboardComplaintQueue } from "./service-complaint";
import { supabase } from "@/integrations/supabase/client";
import { taskAssigneeLabel, fetchTasks, OPEN_TASK_STATUSES, type ProjectTask } from "@/lib/tasks";

import { isTodayTask, sortWorkspaceTasks } from "@/lib/task-workspace";

const sb = supabase as any;

export const departmentDashboardKey = (department: DashboardDepartment | undefined, actorId?: string) =>
  actorId ? (["department_dashboard", department, actorId] as const) : (["department_dashboard", department] as const);

export type DashboardDepartment = "rnd" | "mechanical" | "procurement" | "production" | "facility" | "operations" | "service" | "sales" | "hr" | "finance";

export const departmentDefinitions: { id: DashboardDepartment; label: string; permission: string }[] = [
  { id: "rnd", label: "Hardware & R&D", permission: "engineering.view" },
  { id: "mechanical", label: "Mechanical Engineering", permission: "engineering.view" },
  { id: "procurement", label: "Procurement, Stores & Incoming Quality", permission: "procurement.view" },
  { id: "production", label: "Production", permission: "production.view" },
  { id: "facility", label: "Facility & Maintenance", permission: "facility.view" },
  { id: "operations", label: "Operations & QMS", permission: "qms.view" },
  { id: "service", label: "Client Service", permission: "customer_service.view" },
  { id: "sales", label: "Sales", permission: "sales.view" },
  { id: "hr", label: "Human Resources", permission: "hr.view" },
  { id: "finance", label: "Finance", permission: "finance.view" },
];

export function getPermittedDepartments(role: string | null, permissions: string[]) {
  return departmentDefinitions.filter((department) => role === "admin" || permissions.includes(department.permission));
}

export function departmentAccessLabel(label: string) {
  return `${label} department`;
}

export type DashboardMetric = {
  purchaseQueue?: PurchaseQueue;
  complaintQueue?: DashboardComplaintQueue;
  paymentStatus?: "APPROVED" | "BLOCKED";
  label: string;
  value: number | null;
  detail: string;
  tone?: "default" | "attention" | "critical";
};

export type DashboardAction = {
  label: string;
  detail: string;
  to: string;
  tone?: "default" | "attention" | "critical";
};

export type DepartmentDashboardData = {
  metrics: DashboardMetric[];
  actions: DashboardAction[];
  workload: { label: string; open: number; blocked: number; overdue: number }[];
  recentDocuments: { id: string; name: string; updatedAt: string }[] | null;
  documentCount: number | null;
  departmentId: string | null;
};

export type DepartmentAvailability = {
  total: number;
  available: number;
  onLeave: number;
  team: { id: string; name: string; designation: string | null; availability: "available" | "on_leave" }[];
};

export type DepartmentTaskFocus = "today" | "overdue" | "pending";

export type DepartmentQuickView = {
  today: number;
  priority: number;
  pending: number;
};

export type DepartmentTaskItem = {
  id: string;
  title: string;
  priority: ProjectTask["priority"];
  status: ProjectTask["status"];
  dueDate: string | null;
  assigneeName: string | null;
  projectCode: string | null;
};

const departmentTaskMap: Record<DashboardDepartment, string[]> = {
  rnd: ["hardware", "firmware"],
  mechanical: ["mechanical"],
  procurement: ["procurement", "qa"],
  production: ["production"],
  facility: [],
  operations: [],
  service: [],
  hr: [],
  sales: ["executive"],
  finance: [],
};

function taskPulse(tasks: ProjectTask[]) {
  const today = new Intl.DateTimeFormat("sv-SE").format(new Date());
  const open = tasks.filter((task) => OPEN_TASK_STATUSES.includes(task.status));
  return {
    open,
    blocked: open.filter((task) => task.status === "blocked"),
    overdue: open.filter((task) => Boolean(task.due_date && task.due_date < today)),
    urgent: open.filter((task) => task.priority === "urgent" || task.priority === "high"),
  };
}

export function tasksForDepartment(tasks: ProjectTask[], department: DashboardDepartment) {
  const taskDepartments = departmentTaskMap[department];
  return tasks.filter(task => {
    if (!task.department_id) return taskDepartments.includes(task.department);
    const record = task.department_record;
    if (!record || record.id !== task.department_id) return false;
    return workspaceForDepartment({ ...record, aliases: [] })?.id === department;
  });
}

const departmentMatches: Record<DashboardDepartment, string[]> = {
  rnd: ["rnd", "research", "engineering", "hardware"],
  mechanical: ["mech", "mechanical", "cad", "enclosure", "tooling"],
  procurement: ["procurement", "purchase", "stores"],
  production: ["production"],
  facility: ["facility", "maintenance"],
  operations: ["operations", "qms", "quality"],
  service: ["customer service", "client service", "customer support"],
  sales: ["sales"],
  hr: ["hr", "human"],
  finance: ["finance"],
};

export async function resolveDepartmentId(workspace: DashboardDepartment): Promise<string | null> {
  const { data, error } = await sb.from("departments").select("id,name,code,aliases").eq("is_active", true);
  if (error) return null;
  const terms = departmentMatches[workspace];
  const match = (data ?? []).find((row: any) => [row.name, row.code, ...(row.aliases ?? [])].filter(Boolean).some((value: string) => terms.some((term) => value.toLowerCase().includes(term))));
  return match?.id ?? null;
}

async function documentSummary(departmentId: string | null) {
  if (!departmentId) return { documentCount: null, recentDocuments: null };
  const [countResult, listResult] = await Promise.all([
    sb.from("drive_nodes").select("id", { count: "exact", head: true }).eq("department_id", departmentId).eq("node_type", "FILE").eq("is_trashed", false),
    sb.from("drive_nodes").select("id,name,updated_at").eq("department_id", departmentId).eq("node_type", "FILE").eq("is_trashed", false).order("updated_at", { ascending: false }).limit(5),
  ]);
  return {
    documentCount: countResult.error ? null : countResult.count,
    recentDocuments: listResult.error
      ? null
      : (listResult.data ?? []).map((item: any) => ({ id: item.id, name: item.name, updatedAt: item.updated_at })),
  };
}

export function departmentTaskFocus(tasks: ProjectTask[], focus: DepartmentTaskFocus, today = new Intl.DateTimeFormat("sv-SE").format(new Date())): DepartmentTaskItem[] {
  const openTasks = tasks.filter((task) => OPEN_TASK_STATUSES.includes(task.status));
  const filtered = openTasks.filter((task) => {
    if (focus === "today") return isTodayTask(task, today);
    if (focus === "overdue") return Boolean(task.due_date && task.due_date < today);
    return true;
  });
  return filtered
    .sort((a, b) => sortWorkspaceTasks(a, b, today))
    .map((task) => ({
      id: task.id,
      title: task.title,
      priority: task.priority,
      status: task.status,
      dueDate: task.due_date,
      assigneeName: task.assignee_id ? taskAssigneeLabel(task) : null,
      projectCode: task.project?.code ?? null,
    }));
}

export function departmentQuickView(tasks: ProjectTask[], department: DashboardDepartment, today = new Intl.DateTimeFormat("sv-SE").format(new Date())): DepartmentQuickView {
  const scopedTasks = tasksForDepartment(tasks, department).filter((task) => OPEN_TASK_STATUSES.includes(task.status));
  return {
    today: scopedTasks.filter((task) => isTodayTask(task, today)).length,
    priority: scopedTasks.filter((task) => task.priority === "urgent" || task.priority === "high").length,
    pending: scopedTasks.length,
  };
}

export async function fetchDepartmentAvailability(departmentId: string): Promise<DepartmentAvailability> {
  const { data: memberships, error: membershipError } = await sb
    .from("employee_departments")
    .select("employee_id, employees!inner(id,display_name,designation,employment_status)")
    .eq("department_id", departmentId);
  if (membershipError) throw membershipError;

  const team = (memberships ?? [])
    .map((membership: any) => membership.employees)
    .filter((employee: any) => employee?.employment_status === "ACTIVE")
    .filter((employee: any, index: number, employees: any[]) => employees.findIndex((candidate) => candidate.id === employee.id) === index);
  if (!team.length) return { total: 0, available: 0, onLeave: 0, team: [] };

  const today = new Date().toISOString().slice(0, 10);
  const { data: leaveRows, error: leaveError } = await sb
    .from("hr_leave_requests")
    .select("employee_id")
    .eq("status", "approved")
    .lte("start_date", today)
    .gte("end_date", today)
    .in("employee_id", team.map((employee: any) => employee.id));
  if (leaveError) throw leaveError;

  const onLeaveIds = new Set((leaveRows ?? []).map((leave: { employee_id: string }) => leave.employee_id));
  const availability = team.map((employee: any) => ({
    id: employee.id,
    name: employee.display_name?.trim() || "Unnamed employee",
    designation: employee.designation ?? null,
    availability: onLeaveIds.has(employee.id) ? "on_leave" as const : "available" as const,
  }));
  const onLeave = availability.filter((employee: { availability: "available" | "on_leave" }) => employee.availability === "on_leave").length;
  return { total: availability.length, available: availability.length - onLeave, onLeave, team: availability };
}

async function count(table: string, apply?: (query: any) => any) {
  let query = sb.from(table).select("id", { count: "exact", head: true });
  if (apply) query = apply(query);
  const { count: total, error } = await query;
  return error ? null : total;
}

export async function fetchDepartmentDashboard(department: DashboardDepartment, actorId?: string): Promise<DepartmentDashboardData> {
  const [allTasks, departmentId] = await Promise.all([fetchTasks(), resolveDepartmentId(department)]);
  const scopedTasks = tasksForDepartment(allTasks, department);
  const pulse = taskPulse(scopedTasks);
  const sharedWorkload = [{ label: "Work queue", open: pulse.open.length, blocked: pulse.blocked.length, overdue: pulse.overdue.length }];
  const documents = await documentSummary(departmentId);
  const base = { ...documents, departmentId };

  if (department === "rnd") {
    const lowStock = await count("components", (query) => query.eq("needs_review", true));
    return {
      metrics: [
        { label: "Open engineering work", value: pulse.open.length, detail: "Hardware, firmware and mechanical tasks" },
        { label: "Blocked work", value: pulse.blocked.length, detail: "Needs a lead decision", tone: pulse.blocked.length ? "critical" : "default" },
        { label: "Priority tasks", value: pulse.urgent.length, detail: "High and urgent work", tone: pulse.urgent.length ? "attention" : "default" },
        { label: "Parts to review", value: lowStock, detail: "Inventory items awaiting review", tone: lowStock ? "attention" : "default" },
      ],
      actions: [
        { label: "Review task board", detail: "Assign owners, unblock work and check due dates.", to: "/tasks" },
        { label: "Manage projects", detail: "Review project delivery work and team responsibility.", to: "/projects" },
        { label: "Review inventory", detail: "Check parts, bins and engineering stock.", to: "/locations" },
        { label: "Open BOM workspace", detail: "Import or review a project bill of materials.", to: "/bom" },
      ],
      workload: sharedWorkload, ...base,
    };
  }

  if (department === "mechanical") {
    return {
      metrics: [
        { label: "Active CAD models", value: null, detail: "A controlled CAD register count is unavailable" },
        { label: "Priority mechanical work", value: pulse.urgent.length, detail: "High and urgent mechanical tasks", tone: pulse.urgent.length ? "attention" : "default" },
        { label: "Blocked mechanical work", value: pulse.blocked.length, detail: "Mechanical tasks requiring a lead decision", tone: pulse.blocked.length ? "critical" : "default" },
        { label: "Open mechanical work", value: pulse.open.length, detail: "Enclosure and tooling deliverables" },
      ],
      actions: [
        { label: "CAD & Enclosure Drive", detail: "Access 3D STEP models, drawings, and tooling files.", to: "/drive" },
        { label: "Mechanical BOM", detail: "Review plastics, fasteners, gaskets, and thermal pads.", to: "/bom" },
        { label: "Tooling & DFM reviews", detail: "Tooling feasibility and mould flow analysis.", to: "/production" },
        { label: "Review mechanical tasks", detail: "Assign CAD revisions, check DVP and IP67 tests.", to: "/tasks" },
      ],
      workload: sharedWorkload,
      ...base,
    };
  }

  if (department === "procurement") {
    const [openOrders, pendingReceipts, openRequests] = await Promise.all([
      count("purchase_orders", (query) => query.in("status", [...orderQueues.open])),
      count("purchase_orders", (query) => query.in("status", [...orderQueues.receiving])),
      count("purchase_requests", (query) => query.in("status", reviewStatuses)),
    ]);
    return {
      metrics: [
        { label: "Open purchase orders", purchaseQueue: "open", value: openOrders, detail: "Draft, sent or partially received" },
        { label: "Receiving queue", purchaseQueue: "receiving", value: pendingReceipts, detail: "Orders waiting for inwarding", tone: pendingReceipts ? "attention" : "default" },
        { label: "Requests awaiting review", purchaseQueue: "review", value: openRequests, detail: "Requests awaiting processing", tone: openRequests ? "attention" : "default" },
        { label: "Blocked work", value: pulse.blocked.length, detail: "Operations tasks needing attention", tone: pulse.blocked.length ? "critical" : "default" },
      ],
      actions: [
        { label: "Process purchase requests", detail: "Review demand and take the next procurement step.", to: "/procurement/requests" },
        { label: "Manage purchase orders", detail: "Create, send and track supplier orders.", to: "/procurement/orders" },
        { label: "Receive deliveries", detail: "Complete inwarding for delivered order lines.", to: "/procurement/inward" },
        { label: "Check stores inventory", detail: "Review availability and stock locations.", to: "/stores/inventory" },
      ],
      workload: sharedWorkload, ...base,
    };
  }

  if (department === "production") {
    const [active, materialReview, ready] = await Promise.all([
      count("work_orders", (query) => query.in("status", ["RELEASED", "IN_PROGRESS", "ON_HOLD"])),
      count("work_orders", (query) => query.eq("status", "MATERIAL_REVIEW")),
      count("work_orders", (query) => query.eq("status", "READY_TO_RELEASE")),
    ]);
    return {
      metrics: [
        { label: "Active work orders", value: active, detail: "Released, in progress or on hold" },
        { label: "Material reviews", value: materialReview, detail: "Orders needing material decisions", tone: materialReview ? "attention" : "default" },
        { label: "Ready to release", value: ready, detail: "Controlled work ready for release" },
        { label: "Blocked work", value: pulse.blocked.length, detail: "Production tasks needing a lead", tone: pulse.blocked.length ? "critical" : "default" },
      ],
      actions: [
        { label: "Control work orders", detail: "Review material readiness and release status.", to: "/production" },
        { label: "Open shop floor", detail: "Track execution and in-process activity.", to: "/production/shopfloor" },
        { label: "Review finished goods", detail: "Manage controlled finished-goods release.", to: "/production/release" },
        { label: "Review tasks", detail: "Assign production work and resolve blockers.", to: "/tasks" },
      ],
      workload: sharedWorkload, ...base,
    };
  }

  if (department === "facility") {
    return {
      metrics: [
        { label: "Open facility work", value: pulse.open.length, detail: "Maintenance, security, utility and asset tasks" },
        { label: "Blocked work", value: pulse.blocked.length, detail: "Requires lead attention", tone: pulse.blocked.length ? "critical" : "default" },
        { label: "Overdue work", value: pulse.overdue.length, detail: "Past due date", tone: pulse.overdue.length ? "attention" : "default" },
        { label: "Priority tasks", value: pulse.urgent.length, detail: "High and urgent work", tone: pulse.urgent.length ? "attention" : "default" },
      ],
      actions: [
        { label: "Manage facilities", detail: "Review sites, rooms and responsible owners.", to: "/facility" },
        { label: "Manage maintenance", detail: "Plan work and close service actions.", to: "/maintenance" },
        { label: "Review assets", detail: "Track custodianship and asset status.", to: "/assets" },
        { label: "Review security", detail: "Open controlled security operations.", to: "/security" },
      ],
      workload: sharedWorkload, ...base,
    };
  }

  if (department === "hr") {
    const [openRequisitions, leaveWaiting, learning] = await Promise.all([
      count("hr_job_requisitions", (query) => query.eq("status", "open")),
      count("hr_leave_requests", (query) => query.in("status", ["submitted", "pending_manager", "pending_hr"])),
      count("hr_training_enrollments", (query) => query.neq("status", "completed")),
    ]);
    return {
      metrics: [
        { label: "Open requisitions", value: openRequisitions, detail: "Roles in the hiring pipeline" },
        { label: "Leave approvals", value: leaveWaiting, detail: "Requests waiting for action", tone: leaveWaiting ? "attention" : "default" },
        { label: "Learning in progress", value: learning, detail: "Training assignments still active" },
        { label: "Company work queue", value: pulse.open.length, detail: "Tasks visible to HR leads" },
      ],
      actions: [
        { label: "Open HR overview", detail: "Review people operations at a glance.", to: "/hr" },
        { label: "Manage recruitment", detail: "Move candidates and requisitions forward.", to: "/hr/recruitment" },
        { label: "Review leave desk", detail: "Action leave requests and balances.", to: "/hr/leave" },
        { label: "Manage learning", detail: "Review training assignments and completion.", to: "/hr/training" },
      ],
      workload: sharedWorkload, ...base,
    };
  }

  if (department === "sales") {
    const [activeOpportunities, waitingCustomer, pendingRequirements] = await Promise.all([
      count("sales_opportunities", (query) => query.eq("status", "active")),
      count("sales_opportunities", (query) => query.in("stage", ["requirement_pending", "clarification_required", "customer_review", "waiting_customer_authorization"])),
      count("customer_requirements", (query) => query.in("status", ["draft", "under_review", "clarification_required"])),
    ]);
    return {
      metrics: [
        { label: "Active opportunities", value: activeOpportunities, detail: "Customer development in progress" },
        { label: "Waiting on customer", value: waitingCustomer, detail: "Follow-up or customer action needed", tone: waitingCustomer ? "attention" : "default" },
        { label: "Requirements in review", value: pendingRequirements, detail: "Controlled customer inputs" },
        { label: "Priority work", value: pulse.urgent.length, detail: "High and urgent commercial tasks", tone: pulse.urgent.length ? "attention" : "default" },
      ],
      actions: [
        { label: "Open sales overview", detail: "Review pipeline, requirements and handovers.", to: "/sales" },
        { label: "Manage customers", detail: "Open the customer master and contacts.", to: "/customers" },
        { label: "Review tasks", detail: "Assign commercial follow-ups and due work.", to: "/tasks" },
      ],
      workload: sharedWorkload, ...base,
    };
  }

  if (department === "finance") {
    const [expenseRequests, blockedMilestones, approvedMilestones] = await Promise.all([
      count("quick_expenses"),
      count("payment_milestones", (query) => query.eq("status", "BLOCKED")),
      count("payment_milestones", (query) => query.eq("status", "APPROVED")),
    ]);
    return {
      metrics: [
        { label: "Expense requests", value: expenseRequests, detail: "Requests visible in the expense register" },
        { label: "Blocked milestones", paymentStatus: "BLOCKED", value: blockedMilestones, detail: "Payment milestones in blocked status", tone: blockedMilestones ? "attention" : "default" },
        { label: "Approved milestones", paymentStatus: "APPROVED", value: approvedMilestones, detail: "Payment milestones marked approved" },
      ],
      actions: [
        { label: "Expense requests", detail: "Open the scoped expense register.", to: "/finance/expenses" },
        { label: "Payment milestones", detail: "Review vendor milestone status and due dates.", to: "/finance/payment-plans" },
      ],
      workload: sharedWorkload, ...base,
    };
  }

  if (department === "service") {
    const today = complaintDay();
    const [open, response, closure, mine, unassigned, responseToday, closureToday] = await Promise.all([
      count("customer_complaints", q => q.in("status", [...activeComplaintStates])),
      count("customer_complaints", q => q.in("status", [...activeComplaintStates]).or(noRecordedResponse).lt("response_due_date", today)),
      count("customer_complaints", q => q.in("status", [...activeComplaintStates]).lt("closure_due_date", today)),
      actorId ? count("customer_complaints", q => q.in("status", [...activeComplaintStates]).eq("owner_user_id", actorId)) : null,
      count("customer_complaints", q => q.in("status", [...activeComplaintStates]).is("owner_user_id", null)),
      count("customer_complaints", q => q.in("status", [...activeComplaintStates]).or(noRecordedResponse).eq("response_due_date", today)),
      count("customer_complaints", q => q.in("status", [...activeComplaintStates]).eq("closure_due_date", today)),
    ]);
    return {
      metrics: [
        { label: "Open complaints", complaintQueue: "active", value: open, detail: "Open, investigating or waiting for customer" },
        { label: "Overdue responses", complaintQueue: "response", value: response, detail: "Response due before " + today + " UTC without a recorded update", tone: response ? "critical" : "default" },
        { label: "My open complaints", complaintQueue: "mine", value: mine, detail: "Assigned to you and still open" },
        { label: "Unassigned complaints", complaintQueue: "unassigned", value: unassigned, detail: "Open complaints needing an owner", tone: unassigned ? "attention" : "default" },
        { label: "Responses due today", complaintQueue: "responseToday", value: responseToday, detail: "No recorded customer update · " + today + " UTC", tone: responseToday ? "attention" : "default" },
        { label: "Closures due today", complaintQueue: "closureToday", value: closureToday, detail: "Open complaints due on " + today + " UTC", tone: closureToday ? "attention" : "default" },
        { label: "Overdue closures", complaintQueue: "overdue", value: closure, detail: "Closure due before " + today + " UTC", tone: closure ? "attention" : "default" },
      ],
      actions: [
        { label: "Complaint register", detail: "Review customer issues and dispatch-linked complaints.", to: "/customer-service/complaints" },
        { label: "Warranty", detail: "Review warranty records.", to: "/customer-service/warranty" },
        { label: "Field failures", detail: "Review field failure records.", to: "/customer-service/field-failures" },
        { label: "Returns", detail: "Review return records.", to: "/customer-service/returns" },
      ],
      workload: sharedWorkload, ...base,
    };
  }

  const today = complaintDay();
  const [openAudits, openCapas, complaints, overdueClosures, overdueResponses] = await Promise.all([
    count("qms_audits", (query) => query.in("status", ["PLANNED", "IN_PROGRESS"])),
    count("qms_capas", (query) => query.in("status", ["OPEN", "IN_PROGRESS", "PENDING_VERIFICATION"])),
    count("customer_complaints", (query) => query.in("status", [...activeComplaintStates])),
    count("customer_complaints", (query) => query.in("status", [...activeComplaintStates]).lt("closure_due_date", today)),
    count("customer_complaints", (query) => query.in("status", [...activeComplaintStates])
      .or(noRecordedResponse).lt("response_due_date", today)),
  ]);
  return {
    metrics: [
      { label: "Open audits", value: openAudits, detail: "Planned or in-progress audits" },
      { label: "Open CAPAs", value: openCapas, detail: "Corrective actions still active", tone: openCapas ? "attention" : "default" },
      { label: "Customer complaints", complaintQueue: "active", value: complaints, detail: "Open, investigating or waiting for the customer", tone: complaints ? "critical" : "default" },
      { label: "Overdue responses", complaintQueue: "response", value: overdueResponses, detail: "Open complaints due before " + today + " UTC with no customer update recorded", tone: overdueResponses ? "critical" : "default" },
      { label: "Overdue complaint closures", complaintQueue: "overdue", value: overdueClosures, detail: "Open complaints with closure due before " + today + " UTC", tone: overdueClosures ? "critical" : "default" },
      { label: "Blocked quality work", value: pulse.blocked.length, detail: "Quality tasks needing a lead", tone: pulse.blocked.length ? "critical" : "default" },
    ],
    actions: [
      { label: "Open QMS", detail: "Review audit, CAPA and quality governance work.", to: "/qms" },
      { label: "Incoming quality", detail: "Review inspection and incoming-material actions.", to: "/quality/incoming" },
      { label: "Customer quality", detail: "Manage complaints, returns and field issues.", to: "/customer-service" },
      { label: "Review tasks", detail: "Assign quality work and resolve blockers.", to: "/tasks" },
    ],
    workload: sharedWorkload, ...base,
  };
}