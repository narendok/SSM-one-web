/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { TaskChecklist } from "./CommandCenter";
import type { ProjectTask } from "@/lib/tasks";

const update = vi.hoisted(() => vi.fn());
vi.mock("@/lib/tasks", async original => ({
  ...await original<typeof import("@/lib/tasks")>(), updateTask: update,
}));
vi.mock("@tanstack/react-router", async original => ({
  ...await original<typeof import("@tanstack/react-router")>(),
  Link: ({children, params, hash, search}: {children: React.ReactNode; params:{projectId:string}; hash:string; search:{tab:string}}) =>
    <a href={"/projects/" + params.projectId + "?tab=" + search.tab + "#" + hash}>{children}</a>,
}));
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); });

function mount() {
  const client = new QueryClient();
  const keys = [["command-center-tasks","actor"],["project_tasks","project","stage-links"],
    ["department_dashboard","finance","actor"],["open_task_count"],["shared_product_lifecycle","project"],
    ["my-project-lifecycle-work","actor"]];
  keys.forEach(key => client.setQueryData(key, []));
  const base: ProjectTask = {
    id:"stage-task", title:"Stage work", project_id:"project", department:"hardware",
    department_id:null, description:null, assignee_id:null, status:"todo", priority:"high",
    due_date:null, estimated_hours:null, logged_hours:null, ppap_element:null, drive_node_id:null,
    pcb_task_id:null, purchase_request_id:null, qms_capa_id:null, customer_complaint_id:null,
    sort_order:1, created_by:null, created_at:"2026-10-01", updated_at:"2026-10-01",
  };
  const tasks: ProjectTask[] = [
    {...base, lifecycle_source_key:"linked"},
    {...base, id:"quality", title:"Inspection", department:"qa", assignee_id:"unavailable"},
  ];
  render(<QueryClientProvider client={client}>
    <TaskChecklist title="Work" description="Pending" tasks={tasks} />
  </QueryClientProvider>);
  return {client,keys};
}

it("routes controlled tasks to their stage and refreshes all task views after QA confirmation", async () => {
  const user = userEvent.setup();
  const {client,keys} = mount();
  expect(screen.getByRole("link",{name:"Open stage"}).getAttribute("href")).toBe("/projects/project?tab=lifecycle#task-stage-task");
  expect(screen.queryByLabelText("Mark Stage work complete")).toBeNull();
  expect(screen.getByText("Assigned member unavailable")).toBeTruthy();
  const confirm = vi.spyOn(window,"confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  const checkbox = screen.getByRole("checkbox",{name:"Mark Inspection complete"});
  await user.click(checkbox);
  expect(update).not.toHaveBeenCalled();
  await user.click(checkbox);
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(update).toHaveBeenCalledExactlyOnceWith("quality",{status:"done"});
  await waitFor(() => keys.forEach(key => expect(client.getQueryState(key)?.isInvalidated).toBe(true)));
});
