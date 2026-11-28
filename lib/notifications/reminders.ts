import { prisma } from "@/lib/prisma";
import { appUrl } from "@/lib/app-url";
import { addDays, formatShortDay, workspaceDayStart } from "@/lib/time-off/dates";
import { enqueueWebhooks } from "@/lib/webhooks/deliver";
import type { WebhookLine } from "@/lib/webhooks/format";

const when = (deadline: string, today: string) =>
  deadline < today ? "overdue since" : deadline === today ? "due today," : "due tomorrow,";

/**
 * The morning reminders: open, assigned tasks due today or tomorrow, or
 * overdue since yesterday. The assignee gets a notification; each project's
 * channels that follow reminders get one message listing its tasks.
 */
export async function sendDueReminders(today: string) {
  const days = [addDays(today, -1), today, addDays(today, 1)];
  const tasks = await prisma.task.findMany({
    where: {
      deadline: { in: days.map((day) => new Date(day)) }, status: { notIn: ["COMPLETED", "CANCELLED"] },
      assigned_to: { not: null }, assignee: { is_active: true },
      // Once per Warsaw day: a rerun the same day reminds nobody twice, and a run
      // by hand in the afternoon does not stop the next morning's reminders.
      notices: { none: { type: "TASK_DUE", created_at: { gte: workspaceDayStart(today) } } },
    },
    orderBy: [{ deadline: "asc" }, { id: "asc" }],
    select: {
      id: true, title: true, deadline: true, assigned_to: true, project_id: true,
      project: { select: { name: true } }, assignee: { select: { first_name: true, last_name: true } },
    },
  });
  if (tasks.length === 0) return { reminded: 0, channels: 0 };

  const base = appUrl();
  // Not Map.groupBy: the app still supports Node 20.
  const byProject = new Map<number, typeof tasks>();
  for (const task of tasks) byProject.set(task.project_id, [...byProject.get(task.project_id) ?? [], task]);
  let channels = 0;
  await prisma.$transaction(async (tx) => {
    await tx.notification.createMany({
      data: tasks.map((task) => ({ user_id: task.assigned_to!, type: "TASK_DUE" as const, task_id: task.id })),
    });
    for (const [projectId, list] of byProject) {
      const lines: WebhookLine[] = list.map((task) => {
        const deadline = task.deadline!.toISOString().slice(0, 10);
        return {
          who: task.assignee ? `${task.assignee.first_name} ${task.assignee.last_name}` : undefined,
          text: `${when(deadline, today)} ${formatShortDay(deadline, today)}:`,
          what: task.title, url: `${base}/?task=${task.id}`,
        };
      });
      channels += await enqueueWebhooks(tx, projectId, "TASK_DUE", { project: list[0].project.name, projectUrl: `${base}/?project=${projectId}`, lines });
    }
  });
  return { reminded: tasks.length, channels };
}
