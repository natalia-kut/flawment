import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { visibleProjects } from "@/lib/rbac";
import { addDays, workspaceDayStart, workspaceToday } from "@/lib/time-off/dates";
import { defineTool } from "./define";
import { day, recordId } from "./inputs";

const taskSelect = {
  id: true, title: true, status: true, priority: true, deadline: true, created_at: true, updated_at: true,
  project: { select: { id: true, name: true } },
  stage: { select: { id: true, name: true } },
  assignee: { select: { id: true, first_name: true, last_name: true, role: true } },
} as const;

// Administrators stay hidden from standard users, as everywhere else in the app.
function publicTask<T extends { assignee: { role: string } | null }>(task: T, showAdmins: boolean) {
  return { ...task, assignee: task.assignee?.role === "SUPER_ADMIN" && !showAdmins ? null : task.assignee };
}

export const getProject = defineTool({
  name: "get_project",
  description: "Gets details and member IDs for a visible project. Use this to resolve assignees by name within a project.",
  status: "Opening the project…",
  input: z.object({ project_id: recordId }),
  async run({ project_id }, { actor }) {
    if (!actor) return { ok: false, error: "Sign in first." };
    const project = await prisma.project.findFirst({
      where: { id: project_id, ...visibleProjects(actor) },
      select: {
        id: true, name: true, description: true, status: true, start_date: true, end_date: true,
        memberships: {
          where: actor.role === "SUPER_ADMIN" ? {} : { user: { role: "USER" } },
          select: { role: true, user: { select: { id: true, first_name: true, last_name: true } } },
          orderBy: { id: "asc" }, take: 101,
        },
      },
    });
    if (!project) return { ok: false, error: "Project unavailable." };
    const { memberships, ...details } = project;
    return { ok: true, value: { ...details, members: memberships.slice(0, 100), moreMembers: memberships.length > 100 } };
  },
});

export const listTasks = defineTool({
  name: "list_tasks",
  description: "Lists tasks in visible projects. Filter by project, assignee, mine (current user), or title. Use last_week for the previous Monday to Sunday in Warsaw, or provide from/to (inclusive Warsaw dates). Provide date_field for either period. Updated is the last edit, not completion history. Use after_id to page.",
  status: "Looking up tasks…",
  input: z.object({
    project_id: recordId.optional(), assignee_id: recordId.optional(), mine: z.boolean().optional(),
    title: z.string().trim().min(1).max(100).optional(), after_id: recordId.optional(),
    from: day.optional(), to: day.optional(), last_week: z.boolean().optional(),
    date_field: z.enum(["deadline", "created_at", "updated_at"]).optional(),
  }),
  async run({ project_id, assignee_id, mine, title, after_id, from, to, last_week, date_field }, { actor }) {
    if (!actor) return { ok: false, error: "Sign in first." };
    if (last_week) {
      if (from || to) return { ok: false, error: "Use either last_week or explicit dates." };
      const today = workspaceToday();
      const monday = addDays(today, -((new Date(today).getUTCDay() + 6) % 7));
      from = addDays(monday, -7);
      to = addDays(monday, -1);
    }
    if ((from || to || date_field) && (!from || !to || !date_field || from > to)) {
      return { ok: false, error: "Provide an ordered from/to range and date_field." };
    }
    // Deadlines are plain dates; the timestamps are compared against Warsaw days.
    const period = from && to && date_field ? {
      [date_field]: date_field === "deadline"
        ? { gte: new Date(from), lt: new Date(addDays(to, 1)) }
        : { gte: workspaceDayStart(from), lt: workspaceDayStart(addDays(to, 1)) },
    } : {};
    const assignee = mine ? actor.id : assignee_id;
    const tasks = await prisma.task.findMany({
      where: {
        project: visibleProjects(actor), project_id, assigned_to: assignee,
        ...(assignee && actor.role !== "SUPER_ADMIN" ? { assignee: { role: "USER" } } : {}),
        ...(title ? { title: { contains: title, mode: "insensitive" } } : {}),
        ...(after_id ? { id: { lt: after_id } } : {}),
        ...period,
      },
      select: taskSelect, orderBy: { id: "desc" }, take: 26,
    });
    return { ok: true, value: {
      tasks: tasks.slice(0, 25).map((task) => publicTask(task, actor.role === "SUPER_ADMIN")),
      date_range: from && to ? { from, to, date_field } : null,
      next_after_id: tasks.length > 25 ? tasks[24].id : null,
    } };
  },
});

export const getTask = defineTool({
  name: "get_task",
  description: "Gets a task by ID, including its full description, project, stage, deadline, status, and assignee.",
  status: "Opening task details…",
  input: z.object({ task_id: recordId }),
  async run({ task_id }, { actor }) {
    if (!actor) return { ok: false, error: "Sign in first." };
    const task = await prisma.task.findFirst({
      where: { id: task_id, project: visibleProjects(actor) },
      select: { ...taskSelect, description: true },
    });
    if (!task) return { ok: false, error: "Task unavailable." };
    return { ok: true, value: publicTask(task, actor.role === "SUPER_ADMIN") };
  },
});
