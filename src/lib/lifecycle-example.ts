import type { Project } from "./projects";

export function lifecycleExample(project: Pick<Project, "id" | "code">) {
  if (project.id === "prj-tlm-001" && project.code === "PRJ-TLM-001") return "reuse";
  if (project.id === "prj-tlm-002" && project.code === "PRJ-TLM-002") return "modification";
  return null;
}
