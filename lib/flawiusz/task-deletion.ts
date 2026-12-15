import { prisma } from "@/lib/prisma";
import { can, visibleProjects, type Actor } from "@/lib/rbac";

/** Tasks Flawiusz proposes to delete: nothing goes until the user clicks Delete on the card. */
export type TaskDeletion = { tasks: { id: number; title: string; project: { id: number; name: string } }[] };

export class TaskDeletionError extends Error {}

/** Checked before the card is shown, so nobody is asked to confirm what they may not do. */
export async function prepareTaskDeletion(actor: Actor, taskIds: number[]): Promise<TaskDeletion> {
  const ids = [...new Set(taskIds)];
  const tasks = await prisma.task.findMany({
    where: { id: { in: ids }, project: visibleProjects(actor) }, orderBy: { id: "asc" },
    select: {
      id: true, title: true, created_by: true,
      project: { select: { id: true, name: true, memberships: { where: { user_id: actor.id }, select: { role: true } } } },
    },
  });
  if (tasks.length !== ids.length) throw new TaskDeletionError("Some of these tasks are unavailable. Look them up again.");
  const refused = tasks.filter(({ created_by, project }) => created_by !== actor.id && !can(project.memberships[0]?.role ?? null, "tasks:manage", actor.role));
  if (refused.length) {
    throw new TaskDeletionError(`The user can only delete tasks they added. They did not add: ${refused.map((task) => task.title).join("; ")}.`);
  }
  return { tasks: tasks.map(({ id, title, project }) => ({ id, title, project: { id: project.id, name: project.name } })) };
}
