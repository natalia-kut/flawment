import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { visibleProjects } from "@/lib/rbac";
import { addComment } from "@/lib/tasks/comments";
import { changeTaskStatus, createTask, patchTask, TaskError, taskStatuses } from "@/lib/tasks/service";
import { taskPriorities } from "@/lib/documents/types";
import { defineTool } from "./define";
import { day, recordId, weekday } from "./inputs";
import { form, refusable } from "./service-call";

/**
 * Chat and MCP share the app's task services, permissions, and notifications.
 */

const service = <T>(call: () => Promise<T>) => refusable(TaskError, call);
// The weekday lets the model notice a date it got wrong.
const savedDay = (value: string | null | undefined) => value ? { deadline: value, deadline_weekday: weekday(value) } : {};

export const createTaskTool = defineTool({
  name: "create_task",
  description: "Adds a task to a project. Contributors may assign it only to themselves. Returns the new task's id.",
  status: "Adding the task…",
  changesWorkspace: true,
  input: z.object({
    project_id: recordId,
    title: z.string().trim().min(1).max(150),
    description: z.string().max(5000).optional(),
    priority: z.enum(taskPriorities).default("MEDIUM"),
    deadline: day.optional(),
    assignee_id: recordId.optional(),
    stage_id: recordId.optional(),
  }),
  async run({ project_id, title, description, priority, deadline, assignee_id, stage_id }, { actor }) {
    if (!actor) return { ok: false, error: "Sign in first." };
    const result = await service(() => createTask(actor, form({
      project_id, title, description, priority, deadline, assigned_to: assignee_id, stage_id,
    })));
    return result.ok ? { ok: true, value: { id: result.value.id, title, project_id, ...savedDay(deadline) } } : result;
  },
  note: ({ id, title, project_id }) => `Added task "${title}" = task_id ${id} in project_id ${project_id}`,
});

export const updateTask = defineTool({
  name: "update_task",
  description: "Changes a task's title, description, priority, deadline, assignee or stage; only the fields given change. Use null for deadline, assignee_id or stage_id to clear it. For the status use update_task_status. Contributors may edit only tasks they added, and assign only themselves.",
  status: "Updating the task…",
  changesWorkspace: true,
  input: z.object({
    task_id: recordId,
    title: z.string().trim().min(1).max(150).optional(),
    description: z.string().max(5000).optional(),
    priority: z.enum(taskPriorities).optional(),
    deadline: day.nullable().optional(),
    assignee_id: recordId.nullable().optional(),
    stage_id: recordId.nullable().optional(),
  }),
  async run({ task_id, title, description, priority, deadline, assignee_id, stage_id }, { actor }) {
    if (!actor) return { ok: false, error: "Sign in first." };
    const task = await prisma.task.findFirst({ where: { id: task_id, project: visibleProjects(actor) }, select: { project_id: true } });
    if (!task) return { ok: false, error: "Task unavailable." };
    const blank = (value: string | number | null | undefined) => value === null ? "" : value;
    const result = await service(() => patchTask(actor, form({
      project_id: task.project_id, task_id, title, description, priority,
      deadline: blank(deadline), assigned_to: blank(assignee_id), stage_id: blank(stage_id),
    })));
    return result.ok ? { ok: true, value: { id: task_id, updated: true, ...savedDay(deadline) } } : result;
  },
  note: ({ id }) => `Changed task_id ${id}`,
});

export const updateTaskStatus = defineTool({
  name: "update_task_status",
  description: "Moves a task to another status, as on the board. People who are not managing the project may move only tasks they created or are assigned.",
  status: "Moving the task…",
  changesWorkspace: true,
  input: z.object({ task_id: recordId, status: z.enum(taskStatuses as [string, ...string[]]) }),
  async run({ task_id, status }, { actor }) {
    if (!actor) return { ok: false, error: "Sign in first." };
    const task = await prisma.task.findFirst({ where: { id: task_id, project: visibleProjects(actor) }, select: { project_id: true, status: true } });
    if (!task) return { ok: false, error: "Task unavailable." };
    if (task.status === status) return { ok: true, value: { id: task_id, status } };
    const result = await service(() => changeTaskStatus(actor, form({ project_id: task.project_id, task_id, status, expected_status: task.status })));
    return result.ok ? { ok: true, value: { id: task_id, status } } : result;
  },
});

export const addCommentTool = defineTool({
  name: "add_comment",
  description: "Adds a comment to a task, or a reply when parent_id names a comment on it. The body is Markdown.",
  status: "Writing the comment…",
  changesWorkspace: true,
  input: z.object({ task_id: recordId, body: z.string().trim().min(1).max(10000), parent_id: recordId.optional() }),
  async run({ task_id, body, parent_id }, { actor }) {
    if (!actor) return { ok: false, error: "Sign in first." };
    return service(() => addComment(actor, form({ task_id, body, parent_id })));
  },
});
