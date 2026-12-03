import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { visibleProjects } from "@/lib/rbac";
import { addComment } from "@/lib/tasks/comments";
import { changeTaskStatus, createTask, TaskError, taskStatuses } from "@/lib/tasks/service";
import { taskPriorities } from "@/lib/documents/types";
import { defineTool, type ToolResult } from "@/lib/flawiusz/tools/define";
import { day, recordId } from "@/lib/flawiusz/tools/inputs";

/**
 * Changes an MCP client may make with a token that allows them. Each goes through
 * the same service as the app, so permissions, stale-save checks, notifications
 * and Slack or Discord messages work as if the person had clicked. Not Flawiusz
 * tools: in the chat, changes go through cards the person confirms.
 */

function form(values: Record<string, string | number | undefined>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) if (value !== undefined) data.set(key, String(value));
  return data;
}

// A refusal from the service is meant for the person; anything else stays generic.
async function service<T>(call: () => Promise<T>): Promise<ToolResult<T>> {
  try {
    return { ok: true, value: await call() };
  } catch (error) {
    if (error instanceof TaskError) return { ok: false, error: error.message };
    throw error;
  }
}

export const createTaskTool = defineTool({
  name: "create_task",
  description: "Adds a task to a project. Contributors may assign it only to themselves. Returns the new task's id.",
  status: "Adding the task…",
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
    return service(() => createTask(actor, form({
      project_id, title, description, priority, deadline, assigned_to: assignee_id, stage_id,
    })));
  },
});

export const updateTaskStatus = defineTool({
  name: "update_task_status",
  description: "Moves a task to another status, as on the board. People who are not managing the project may move only tasks they created or are assigned.",
  status: "Moving the task…",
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
  input: z.object({ task_id: recordId, body: z.string().trim().min(1).max(10000), parent_id: recordId.optional() }),
  async run({ task_id, body, parent_id }, { actor }) {
    if (!actor) return { ok: false, error: "Sign in first." };
    return service(() => addComment(actor, form({ task_id, body, parent_id })));
  },
});
