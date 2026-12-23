import type { QueryClient } from "@tanstack/react-query";

// One task can appear in multiple projects' aggregate views and both old and new owner queues.
export async function refreshTaskViews(client: QueryClient) {
  await Promise.all([
    "project_tasks", "open_task_count", "command-center-tasks", "department_dashboard",
    "shared_product_lifecycle", "my-project-lifecycle-work",
  ].map(key => client.invalidateQueries({ queryKey: [key] })));
}
