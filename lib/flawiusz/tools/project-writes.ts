import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { mutateProject, ProjectError } from "@/lib/projects/service";
import { visibleProjects } from "@/lib/rbac";
import { mutateStage, StageError } from "@/lib/stages/service";
import { defineTool } from "./define";
import { day, recordId, weekday } from "./inputs";
import { form, refusable } from "./service-call";

const isoDay = (date: Date | null) => date?.toISOString().slice(0, 10) ?? "";
const savedDay = (value: string | null | undefined) => value ? { deadline: value, deadline_weekday: weekday(value) } : {};

export const createStage = defineTool({
  name: "create_stage",
  description: "Adds a stage to an existing project. Only for people who manage the project (can_manage).",
  status: "Adding the stage…",
  changesWorkspace: true,
  input: z.object({
    project_id: recordId, name: z.string().trim().min(1).max(120),
    description: z.string().max(4000).optional(), deadline: day.optional(),
  }),
  async run({ project_id, name, description, deadline }, { actor }) {
    if (!actor) return { ok: false, error: "Sign in first." };
    const result = await refusable(StageError, () => mutateStage(actor, form({ operation: "create", project_id, name, description, deadline })));
    return result.ok ? { ok: true, value: { id: result.value.id, name: result.value.name, project_id, ...savedDay(deadline) } } : result;
  },
  note: ({ id, name, project_id }) => `Added stage "${name}" = stage_id ${id} in project_id ${project_id}`,
});

export const updateStage = defineTool({
  name: "update_stage",
  description: "Changes a stage's name, description or deadline; only the fields given change, and a null deadline clears it. Only for people who manage the project (can_manage). Get stage ids from get_project.",
  status: "Updating the stage…",
  changesWorkspace: true,
  input: z.object({
    stage_id: recordId, name: z.string().trim().min(1).max(120).optional(),
    description: z.string().max(4000).optional(), deadline: day.nullable().optional(),
  }),
  async run({ stage_id, name, description, deadline }, { actor }) {
    if (!actor) return { ok: false, error: "Sign in first." };
    if (name === undefined && description === undefined && deadline === undefined) return { ok: false, error: "There is nothing to change." };
    const stage = await prisma.projectStage.findFirst({ where: { id: stage_id, project: visibleProjects(actor) } });
    if (!stage) return { ok: false, error: "Stage unavailable." };
    const result = await refusable(StageError, () => mutateStage(actor, form({
      operation: "update", project_id: stage.project_id, stage_id,
      name: name ?? stage.name, description: description ?? stage.description ?? "",
      deadline: deadline === undefined ? isoDay(stage.deadline) : deadline ?? "",
    })));
    return result.ok ? { ok: true, value: { id: stage_id, updated: true, ...savedDay(deadline) } } : result;
  },
});

export const updateProject = defineTool({
  name: "update_project",
  description: "Changes a project's name, description, status or dates; only the fields given change, and a null end_date clears it. Only for people who manage the project (can_manage).",
  status: "Updating the project…",
  changesWorkspace: true,
  input: z.object({
    project_id: recordId, name: z.string().trim().min(1).max(120).optional(), description: z.string().max(4000).optional(),
    status: z.enum(["TO_DO", "IN_PROGRESS", "COMPLETED", "ARCHIVED", "CANCELLED"]).optional(),
    start_date: day.optional(), end_date: day.nullable().optional(),
  }),
  async run({ project_id, end_date, ...changes }, { actor }) {
    if (!actor) return { ok: false, error: "Sign in first." };
    if (end_date === undefined && Object.values(changes).every((value) => value === undefined)) return { ok: false, error: "There is nothing to change." };
    const project = await prisma.project.findFirst({ where: { id: project_id, ...visibleProjects(actor) } });
    if (!project) return { ok: false, error: "Project unavailable." };
    const current = {
      name: project.name, description: project.description ?? "", status: project.status,
      start_date: isoDay(project.start_date), end_date: isoDay(project.end_date),
    };
    // Sent with where they started from, as Edit project does, so a colleague's newer change is not overwritten.
    const base = Object.fromEntries(Object.entries(current).map(([key, value]) => [`expected_${key}`, value]));
    const given = Object.fromEntries(Object.entries({ ...changes, end_date: end_date === null ? "" : end_date }).filter(([, value]) => value !== undefined));
    const result = await refusable(ProjectError, () => mutateProject(actor, form({ operation: "update", project_id, ...current, ...base, ...given })));
    return result.ok ? { ok: true, value: { id: project_id, updated: true } } : result;
  },
});

export const addProjectMember = defineTool({
  name: "add_project_member",
  description: "Adds an active person to a project, as a contributor unless told otherwise; they are notified. Needed before they can be assigned tasks there. Only for people who manage the project (can_manage); only its owner names coordinators. Get the person's id from find_people, or from find_planning_candidates for someone the user does not work with yet.",
  status: "Adding them to the project…",
  changesWorkspace: true,
  input: z.object({ project_id: recordId, user_id: recordId, role: z.enum(["CONTRIBUTOR", "COORDINATOR"]).default("CONTRIBUTOR") }),
  async run({ project_id, user_id, role }, { actor }) {
    if (!actor) return { ok: false, error: "Sign in first." };
    if (!await prisma.project.findFirst({ where: { id: project_id, ...visibleProjects(actor) }, select: { id: true } })) {
      return { ok: false, error: "Project unavailable." };
    }
    // As on the project's Members tab: who manages it may add any active person, and the service checks both.
    const result = await refusable(ProjectError, () => mutateProject(actor, form({ operation: "add", project_id, user_id, role })));
    if (!result.ok) return result;
    const person = await prisma.user.findUniqueOrThrow({ where: { id: user_id }, select: { first_name: true, last_name: true } });
    return { ok: true, value: { project_id, user_id, name: `${person.first_name} ${person.last_name}`, role } };
  },
});
