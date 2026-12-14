import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { visibleProjects, type Actor } from "@/lib/rbac";
import { defineTool } from "./define";

export type ProjectChoice = { id: number; name: string };

/**
 * The projects the user can see, by id and name only: in the same order as on the
 * Documents page, without loading every task, file and absence of each project.
 */
export async function projectList(actor: Actor): Promise<ProjectChoice[]> {
  return prisma.project.findMany({ where: visibleProjects(actor), orderBy: [{ start_date: "desc" }, { id: "asc" }], select: { id: true, name: true } });
}

export const listProjects = defineTool({
  name: "list_projects",
  description: "Lists the projects the user can access, with their ids, status (TO_DO, IN_PROGRESS, COMPLETED, ARCHIVED, CANCELLED), dates, the user's role in each (null when they only see it as a super admin) and the number of open tasks. Shows nothing to the user.",
  status: "Counting the projects…",
  input: z.object({}),
  async run(_, { actor }) {
    if (!actor) return { ok: false, error: "Sign in first." };
    const projects = await prisma.project.findMany({
      where: visibleProjects(actor), orderBy: [{ start_date: "desc" }, { id: "asc" }],
      select: {
        id: true, name: true, status: true, start_date: true, end_date: true,
        memberships: { where: { user_id: actor.id }, select: { role: true } },
        _count: { select: { tasks: { where: { status: { in: ["TO_DO", "IN_PROGRESS", "IN_REVIEW"] } } } } },
      },
    });
    return { ok: true, value: projects.map(({ memberships, _count, start_date, end_date, ...project }) => ({
      ...project,
      start_date: start_date.toISOString().slice(0, 10), end_date: end_date?.toISOString().slice(0, 10) ?? null,
      my_role: memberships[0]?.role ?? null, open_tasks: _count.tasks,
    })) };
  },
});

export const askProject = defineTool({
  name: "ask_project",
  description:
    "Asks the user which project a template is for: shows a button for each of their projects and one for " +
    "all projects. Returns the projects with their ids.",
  status: "Counting the projects…",
  input: z.object({}),
  async run(_, { actor, chosenProjectId }) {
    if (!actor) return { ok: false, error: "Sign in first." };
    if (chosenProjectId !== undefined) {
      return {
        ok: false,
        error: `The user already chose: project_id ${chosenProjectId}. Do not ask again; continue with the template.`,
      };
    }
    return { ok: true, value: await projectList(actor) };
  },
  // The buttons are the question, so wait for the user instead of letting the
  // model ask again in words.
  show(projects, emit) {
    emit({ type: "projects", projects });
    return { question: "Which project is this template for?" };
  },
});
