import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { canStartProject } from "@/lib/projects/service";
import { can, visibleProjects } from "@/lib/rbac";
import { addDays, daySpan, workspaceToday } from "@/lib/time-off/dates";
import { taskStatuses } from "@/lib/tasks/service";
import type { Prisma } from "@/src/generated/prisma/client";
import type { TaskStatus } from "@/src/generated/prisma/enums";
import { day, projectPlanSchema, recordId } from "../project-plan-schema";
import { prepareProjectPlan, ProjectPlanError } from "../project-plan";
import { defineTool } from "./define";
import { weekday } from "./inputs";
import { personName } from "./names";

const taskSelect = {
  id: true, title: true, status: true, priority: true, deadline: true, created_at: true, updated_at: true, completed_at: true,
  project: { select: { id: true, name: true } },
  stage: { select: { id: true, name: true } },
  assignee: { select: { id: true, first_name: true, last_name: true, role: true } },
} as const;

function publicTask<T extends { assignee: { role: string } | null }>(task: T, showAdmins: boolean) {
  return { ...task, assignee: task.assignee?.role === "SUPER_ADMIN" && !showAdmins ? null : task.assignee };
}

// Warsaw midnight converted to UTC, including when the requested week crosses a DST change.
function startOfDay(value: string) {
  const utc = new Date(value);
  const hour = Number(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Warsaw", hour: "numeric", hourCycle: "h23",
  }).format(utc));
  return new Date(utc.getTime() - hour * 3_600_000);
}

// Monday to Sunday in Warsaw: this week, or the one before it.
export function calendarWeek(which: "this" | "last", today = workspaceToday()) {
  const monday = addDays(today, -((new Date(today).getUTCDay() + 6) % 7) - (which === "last" ? 7 : 0));
  return { from: monday, to: addDays(monday, 6) };
}

const openStatuses = ["TO_DO", "IN_PROGRESS", "IN_REVIEW"] as const;

export const getProject = defineTool({
  name: "get_project",
  description: "Gets details, stages (with ids and deadlines) and member ids and roles for a visible project, and whether the user manages it (can_manage). members_without_access are still on the project but their accounts are deactivated: they can be removed from it, but never suggest or contact them. Only members can be assigned its tasks. Use this to resolve assignees by name within a project, and for the stage of a task.",
  status: "Opening the project…",
  input: z.object({ project_id: recordId }),
  async run({ project_id }, { actor }) {
    if (!actor) return { ok: false, error: "Sign in first." };
    const project = await prisma.project.findFirst({
      where: { id: project_id, ...visibleProjects(actor) },
      select: {
        id: true, name: true, description: true, status: true, start_date: true, end_date: true,
        stages: { select: { id: true, name: true, deadline: true }, orderBy: [{ deadline: { sort: "asc", nulls: "last" } }, { id: "asc" }], take: 50 },
        memberships: {
          where: actor.role === "SUPER_ADMIN" ? {} : { user: { role: "USER" } },
          select: { role: true, user: { select: { id: true, first_name: true, last_name: true, is_active: true } } },
          orderBy: { id: "asc" }, take: 101,
        },
      },
    });
    if (!project) return { ok: false, error: "Project unavailable." };
    const { memberships, ...details } = project;
    const mine = await prisma.projectMembership.findFirst({ where: { project_id, user_id: actor.id }, select: { role: true } });
    const people = memberships.slice(0, 100).map(({ role, user: { is_active, ...user } }) => ({ role, user, is_active }));
    return { ok: true, value: {
      ...details, can_manage: can(mine?.role ?? null, "tasks:manage", actor.role),
      members: people.filter((member) => member.is_active).map(({ role, user }) => ({ role, user })),
      // Deactivated accounts stay on the project until someone removes them, but cannot sign in or help.
      members_without_access: people.filter((member) => !member.is_active).map(({ role, user }) => ({ role, user })),
      moreMembers: memberships.length > 100,
    } };
  },
});

export const listTasks = defineTool({
  name: "list_tasks",
  description: "Lists tasks in visible projects, newest first, 25 at a time, with the total number that match. Filter by project, assignee, mine, title, statuses, open (not completed or cancelled) or overdue (open with a deadline before today). For a period use this_week or last_week (Monday to Sunday in Warsaw), or from/to (inclusive Warsaw dates), with a date_field: deadline, created_at, updated_at (last edit) or completed_at (recorded completion); the weeks default to deadline. Use after_id to page.",
  status: "Looking up tasks…",
  input: z.object({
    project_id: recordId.optional(), assignee_id: recordId.optional(), mine: z.boolean().optional(),
    title: z.string().trim().min(1).max(100).optional(), after_id: recordId.optional(),
    from: day.optional(), to: day.optional(), last_week: z.boolean().optional(), this_week: z.boolean().optional(),
    date_field: z.enum(["deadline", "created_at", "updated_at", "completed_at"]).optional(),
    statuses: z.array(z.enum(taskStatuses as [TaskStatus, ...TaskStatus[]])).min(1).optional(),
    open: z.boolean().optional(), overdue: z.boolean().optional(),
  }),
  async run({ project_id, assignee_id, mine, title, after_id, from, to, last_week, this_week, date_field, statuses, open, overdue }, { actor }) {
    if (!actor) return { ok: false, error: "Sign in first." };
    if (last_week || this_week) {
      if (from || to || (last_week && this_week)) return { ok: false, error: "Use one of this_week, last_week or explicit dates." };
      ({ from, to } = calendarWeek(this_week ? "this" : "last"));
      date_field ??= "deadline";
    }
    if ((from || to || date_field) && (!from || !to || !date_field || from > to)) {
      return { ok: false, error: "Provide an ordered from/to range and date_field." };
    }
    const period = from && to && date_field ? {
      [date_field]: { gte: date_field === "deadline" ? new Date(from) : startOfDay(from), lt: date_field === "deadline" ? new Date(addDays(to, 1)) : startOfDay(addDays(to, 1)) },
    } : {};
    const assignee = mine ? actor.id : assignee_id;
    const today = workspaceToday();
    const where: Prisma.TaskWhereInput = {
      project: visibleProjects(actor), project_id, assigned_to: assignee,
      ...(assignee && actor.role !== "SUPER_ADMIN" ? { assignee: { role: "USER" } } : {}),
      ...(title ? { title: { contains: title, mode: "insensitive" } } : {}),
      AND: [
        period,
        statuses ? { status: { in: statuses } } : {},
        open || overdue ? { status: { in: [...openStatuses] } } : {},
        overdue ? { deadline: { lt: new Date(today) } } : {},
      ],
    };
    const [total, tasks] = await prisma.$transaction([
      prisma.task.count({ where }),
      prisma.task.findMany({
        where: after_id ? { ...where, id: { lt: after_id } } : where,
        select: taskSelect, orderBy: { id: "desc" }, take: 26,
      }),
    ]);
    return { ok: true, value: {
      total,
      tasks: tasks.slice(0, 25).map((task) => publicTask(task, actor.role === "SUPER_ADMIN")),
      date_range: from && to ? { from, to, date_field } : null,
      next_after_id: tasks.length > 25 ? tasks[24].id : null,
    } };
  },
});

export const summarizeWeek = defineTool({
  name: "summarize_week",
  description: "Summarizes a Monday–Sunday week in Warsaw: the previous week by default, this week with this_week, or the seven days starting on a supplied Monday. Counts and examples for tasks created, recorded as completed, and due and still open. Filter by visible project, assignee, or mine. Categories can overlap; samples are limited to five per category.",
  status: "Summarizing the week…",
  input: z.object({
    project_id: recordId.optional(), assignee_id: recordId.optional(), mine: z.boolean().optional(),
    week_start: day.optional(), this_week: z.boolean().optional(),
  }),
  async run({ project_id, assignee_id, mine, week_start, this_week }, { actor }) {
    if (!actor) return { ok: false, error: "Sign in first." };
    if (week_start && this_week) return { ok: false, error: "Use either this_week or week_start." };
    if (week_start && new Date(week_start).getUTCDay() !== 1) return { ok: false, error: "Choose a Monday as the start of the week." };
    const from = week_start ?? calendarWeek(this_week ? "this" : "last").from;
    const end = addDays(from, 7);
    if (project_id && !await prisma.project.findFirst({ where: { id: project_id, ...visibleProjects(actor) }, select: { id: true } })) {
      return { ok: false, error: "Project unavailable." };
    }
    const assignee = mine ? actor.id : assignee_id;
    const scope = {
      project: visibleProjects(actor), project_id, assigned_to: assignee,
      ...(assignee && actor.role !== "SUPER_ADMIN" ? { assignee: { role: "USER" as const } } : {}),
    };
    const timestamps = { gte: startOfDay(from), lt: startOfDay(end) };
    const categories = {
      created: { ...scope, created_at: timestamps },
      completed: { ...scope, completed_at: timestamps, status: "COMPLETED" as const },
      dueStillOpen: {
        ...scope,
        deadline: { gte: new Date(from), lt: new Date(end) },
        status: { in: [...openStatuses] },
      },
    };
    const queries = (where: (typeof categories)[keyof typeof categories]) => [
      prisma.task.count({ where }),
      prisma.task.findMany({
        where, take: 5, orderBy: { id: "desc" },
        select: { id: true, title: true, deadline: true, completed_at: true, project: { select: { name: true } } },
      }),
    ] as const;
    const results = await prisma.$transaction([
      ...queries(categories.created), ...queries(categories.completed), ...queries(categories.dueStillOpen),
    ], { isolationLevel: "RepeatableRead" });
    const [created, createdExamples, completed, completedExamples, dueStillOpen, dueStillOpenExamples] = results;
    return { ok: true, value: {
      from, to: addDays(end, -1),
      created: { count: created, examples: createdExamples },
      completed: { count: completed, examples: completedExamples },
      dueStillOpen: { count: dueStillOpen, examples: dueStillOpenExamples },
      note: "Completions use recorded completion dates. Reopened tasks and older tasks without a recorded completion date cannot be counted as completed that week. Open means open now.",
    } };
  },
});

export const getTask = defineTool({
  name: "get_task",
  description: "Gets a task by ID, including its full description, project, stage, deadline, status, assignee, who added it, and its latest 20 comments (oldest first, with ids for replies).",
  status: "Opening task details…",
  input: z.object({ task_id: recordId }),
  async run({ task_id }, { actor }) {
    if (!actor) return { ok: false, error: "Sign in first." };
    const task = await prisma.task.findFirst({
      where: { id: task_id, project: visibleProjects(actor) },
      select: {
        ...taskSelect, description: true,
        creator: { select: { first_name: true, last_name: true } },
        comments: {
          where: { deleted_at: null }, orderBy: [{ created_at: "desc" }, { id: "desc" }], take: 21,
          select: { id: true, parent_id: true, body: true, created_at: true, author: { select: { first_name: true, last_name: true } } },
        },
      },
    });
    if (!task) return { ok: false, error: "Task unavailable." };
    const { creator, comments, ...details } = task;
    return { ok: true, value: {
      ...publicTask(details, actor.role === "SUPER_ADMIN"),
      added_by: `${creator.first_name} ${creator.last_name}`,
      comments: comments.slice(0, 20).reverse().map(({ author, ...comment }) => ({
        ...comment, author: author ? `${author.first_name} ${author.last_name}` : "Former user",
      })),
      more_comments: comments.length > 20,
    } };
  },
});

export const countTasks = defineTool({
  name: "count_tasks",
  description: "Counts tasks in visible projects by status, with the number of overdue ones, grouped by assignee or project (by default assignee within one project, otherwise project). Use it for workload and progress questions (who has the most open work, how far along a project is). Filter by project, assignee or mine.",
  status: "Counting tasks…",
  input: z.object({
    group_by: z.enum(["assignee", "project"]).optional(),
    project_id: recordId.optional(), assignee_id: recordId.optional(), mine: z.boolean().optional(),
  }),
  async run({ group_by: wanted, project_id, assignee_id, mine }, { actor }) {
    if (!actor) return { ok: false, error: "Sign in first." };
    const assignee = mine ? actor.id : assignee_id;
    const where: Prisma.TaskWhereInput = {
      project: visibleProjects(actor), project_id, assigned_to: assignee,
      ...(assignee && actor.role !== "SUPER_ADMIN" ? { assignee: { role: "USER" } } : {}),
    };
    const group_by = wanted ?? (project_id ? "assignee" : "project");
    const key = group_by === "assignee" ? "assigned_to" : "project_id";
    const overdueWhere = { ...where, status: { in: [...openStatuses] }, deadline: { lt: new Date(workspaceToday()) } };
    const [byStatus, overdue] = await prisma.$transaction([
      prisma.task.groupBy({ by: [key, "status"], where, _count: { _all: true }, orderBy: [{ [key]: "asc" }, { status: "asc" }] }),
      prisma.task.groupBy({ by: [key], where: overdueWhere, _count: { _all: true }, orderBy: { [key]: "asc" } }),
    ]);
    const ids = [...new Set(byStatus.map((row) => row[key]).filter((id): id is number => id !== null))];
    const names = new Map<number, string>(group_by === "assignee"
      ? (await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, first_name: true, last_name: true, role: true } }))
        .filter((user) => user.role !== "SUPER_ADMIN" || actor.role === "SUPER_ADMIN")
        .map((user) => [user.id, personName(user, actor.id)])
      : (await prisma.project.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((project) => [project.id, project.name]));
    const groups = new Map<string, { id: number | null; name: string; by_status: Record<string, number>; total: number; open: number; overdue: number }>();
    const group = (id: number | null) => {
      const name = id === null ? "Unassigned" : names.get(id) ?? "Unassigned";
      const label = id !== null && names.has(id) ? String(id) : "none";
      let found = groups.get(label);
      if (!found) groups.set(label, found = { id: label === "none" ? null : id, name, by_status: {}, total: 0, open: 0, overdue: 0 });
      return found;
    };
    for (const row of byStatus) {
      const entry = group(row[key]);
      const count = (row._count as { _all: number })._all;
      entry.by_status[row.status] = (entry.by_status[row.status] ?? 0) + count;
      entry.total += count;
      if ((openStatuses as readonly string[]).includes(row.status)) entry.open += count;
    }
    for (const row of overdue) group(row[key]).overdue += (row._count as { _all: number })._all;
    return { ok: true, value: { group_by, groups: [...groups.values()].sort((a, b) => b.open - a.open || b.total - a.total), today: workspaceToday() } };
  },
});

export const findPlanningCandidates = defineTool({
  name: "find_planning_candidates",
  description: "For authorized project creators, finds up to 20 active people. Returns job titles, profile skills, recent visible completed projects they belonged to, recorded absences and visible open tasks. Search by name, username or job title. Use next_after_id to look up more people if needed. No absence does not prove spare capacity.",
  status: "Checking who is available…",
  input: z.object({ from: day, to: day, search: z.string().trim().min(1).max(100).optional(), after_id: recordId.optional() }),
  async run({ from, to, search, after_id }, { actor }) {
    if (!actor || !await canStartProject(actor)) return { ok: false, error: "Only managers and super admins can plan staffing for a new project." };
    if (from > to || daySpan(from, to) > 180) return { ok: false, error: "Provide an ordered work window of up to 180 days." };
    const priorProjects = { ...visibleProjects(actor), status: "COMPLETED" as const };
    const people = await prisma.user.findMany({
      where: {
        is_active: true, role: "USER",
        ...(after_id ? { id: { gt: after_id } } : {}),
        ...(search ? { OR: search.split(/\s+/).flatMap((term) => [
          { first_name: { contains: term, mode: "insensitive" as const } },
          { last_name: { contains: term, mode: "insensitive" as const } },
          { username: { contains: term, mode: "insensitive" as const } },
          { job_title: { name: { contains: term, mode: "insensitive" as const } } },
        ]) } : {}),
      },
      select: {
        id: true, first_name: true, last_name: true, skills: true, job_title: { select: { name: true } },
        memberships: {
          where: { project: priorProjects }, take: 3, orderBy: [{ project: { updated_at: "desc" } }, { id: "asc" }],
          select: { role: true, project: { select: { id: true, name: true } } },
        },
        absences: {
          where: { start_date: { lte: new Date(to) }, end_date: { gte: new Date(from) } },
          select: { start_date: true, end_date: true }, orderBy: { start_date: "asc" }, take: 10,
        },
        _count: {
          select: {
            memberships: { where: { project: priorProjects } },
            assigned_tasks: { where: { project: visibleProjects(actor), status: { in: ["TO_DO", "IN_PROGRESS", "IN_REVIEW"] } } },
          },
        },
      },
      orderBy: { id: "asc" }, take: 21,
    });
    return { ok: true, value: {
      people: people.slice(0, 20).map((person) => ({
        id: person.id, name: personName(person, actor.id), jobTitle: person.job_title?.name,
        skills: person.skills,
        recentProjects: person.memberships.map(({ project, role }) => ({ ...project, role })),
        visibleCompletedProjectCount: person._count.memberships,
        no_recorded_absence: person.absences.length === 0,
        absences: person.absences.map(({ start_date, end_date }) => ({
          from: start_date.toISOString().slice(0, 10), to: end_date.toISOString().slice(0, 10),
        })),
        visibleOpenTasks: person._count.assigned_tasks,
      })),
      morePeople: people.length > 20,
      next_after_id: people.length > 20 ? people[19].id : null,
    } };
  },
});

export const proposeProjectPlan = defineTool({
  name: "propose_project_plan",
  description: "Shows a review card for a NEW project and its initial tasks. Creates nothing until the user clicks Create project. Assigned active users will join as contributors. Check availability for each assigned work window first; leave tasks unassigned if no suitable person is known.",
  status: "Putting the project plan together…",
  input: projectPlanSchema.extend({ weekends: z.boolean().optional().describe("True only when the user asked for dates on a weekend.") }),
  async run({ weekends, ...plan }, { actor }) {
    if (!actor) return { ok: false, error: "Sign in first." };
    const onWeekend = plan.tasks.flatMap(({ title, deadline }) => deadline && /^S/.test(weekday(deadline)) ? [`"${title}" (${weekday(deadline)} ${deadline})`] : []);
    if (onWeekend.length && !weekends) return { ok: false, error: `These deadlines fall on a weekend: ${onWeekend.join(", ")}. Move them to a working day, usually the Friday before.` };
    try {
      return { ok: true, value: await prepareProjectPlan(actor, plan) };
    } catch (error) {
      if (error instanceof ProjectPlanError) return { ok: false, error: error.message };
      throw error;
    }
  },
  show(proposal, emit) {
    emit({ type: "project-plan", proposal });
    return { content: "The draft is visible with its dates, people and every task, and the user can edit it. Nothing is saved yet. Do not list the tasks or describe the card and its buttons again: only explain the staffing choices in one to three sentences." };
  },
});
