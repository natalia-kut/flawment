import type { Prisma } from "@/src/generated/prisma/client";
import type { NotificationType, TaskStatus } from "@/src/generated/prisma/enums";
import { appUrl } from "@/lib/app-url";
import { taskStatusLabels } from "@/lib/tasks/labels";
import { deliverSoon, enqueueWebhooks, hasWebhooks } from "@/lib/webhooks/deliver";
import type { WebhookLine } from "@/lib/webhooks/format";

type Tx = Prisma.TransactionClient;

export type NotificationInput = {
  type: NotificationType;
  /** Who should hear of it; empty places, repeats and the actor themselves are dropped. */
  recipients: readonly (number | null | undefined)[];
  /** Who made the change; null for the app itself (a deadline reminder). */
  actorId: number | null;
  /** Whom it is about, for a channel message: the assignee, or the person added. */
  subjectId?: number | null;
  taskId?: number;
  projectId?: number;
  titleRequestId?: number;
  status?: TaskStatus;
};

const fullName = (user: { first_name: string; last_name: string } | null | undefined) => user ? `${user.first_name} ${user.last_name}` : null;

/**
 * Records a notification inside the transaction that made the change, so it
 * exists exactly when the change does: a save that fails or is retried after a
 * conflict leaves no stray or doubled notification behind. Nobody is told of
 * their own change, and deactivated accounts are skipped. The project's Slack
 * and Discord channels that follow the event hear of it too, whoever the
 * recipients are.
 */
export async function notify(tx: Tx, input: NotificationInput) {
  const { type, recipients, actorId, taskId, projectId, titleRequestId, status } = input;
  await toChannels(tx, input);
  const ids = [...new Set(recipients.filter((id): id is number => typeof id === "number" && id !== actorId))];
  if (ids.length === 0) return 0;
  const active = await tx.user.findMany({ where: { id: { in: ids }, is_active: true }, select: { id: true } });
  if (active.length === 0) return 0;
  const { count } = await tx.notification.createMany({
    data: active.map(({ id }) => ({
      user_id: id, type, actor_id: actorId,
      task_id: taskId ?? null, project_id: projectId ?? null, title_request_id: titleRequestId ?? null, status: status ?? null,
    })),
  });
  return count;
}

/** The channel message for a task or project event, as it reads at this moment. */
async function toChannels(tx: Tx, { type, actorId, subjectId, taskId, projectId, status }: NotificationInput) {
  const task = taskId ? await tx.task.findUnique({ where: { id: taskId }, select: { title: true, project_id: true } }) : null;
  const where = task?.project_id ?? projectId;
  if (!where || !await hasWebhooks(tx, where, type)) return;

  const [project, actor, subject] = await Promise.all([
    tx.project.findUniqueOrThrow({ where: { id: where }, select: { name: true } }),
    actorId ? tx.user.findUnique({ where: { id: actorId }, select: { first_name: true, last_name: true } }) : null,
    subjectId ? tx.user.findUnique({ where: { id: subjectId }, select: { first_name: true, last_name: true } }) : null,
  ]);
  const base = appUrl();
  const who = fullName(actor) ?? "Someone";
  const taskLink = task && taskId ? { what: task.title, url: `${base}/?task=${taskId}` } : {};
  const lines: Record<string, WebhookLine> = {
    TASK_ASSIGNED: { who, text: `assigned ${fullName(subject) ?? "someone"}:`, ...taskLink },
    TASK_STATUS: { who, text: `moved to ${status ? taskStatusLabels[status] : "another status"}:`, ...taskLink },
    TASK_COMMENT: { who, text: "commented on", ...taskLink },
    PROJECT_ADDED: { who, text: `added ${fullName(subject) ?? "someone"} to the project` },
  };
  const line = lines[type];
  if (!line) return;
  await enqueueWebhooks(tx, where, type, { project: project.name, projectUrl: `${base}/?project=${where}`, lines: [line] });
  deliverSoon();
}

/** Every active super admin: they decide job title requests. */
export async function administratorIds(tx: Tx) {
  const admins = await tx.user.findMany({ where: { role: "SUPER_ADMIN", is_active: true }, select: { id: true } });
  return admins.map(({ id }) => id);
}
