import { sendDueReminders } from "@/lib/notifications/reminders";
import { deliverPending, pruneDeliveries } from "@/lib/webhooks/deliver";
import { workspaceToday } from "@/lib/time-off/dates";

/**
 * The once-a-day work: deadline reminders, then any webhook deliveries that
 * failed or were left unsent, then old deliveries are cleared away. Run by
 * the app's own scheduler (lib/cron/scheduler.ts) or, on Vercel, by its cron
 * calling /api/cron/daily. Reminders go out once per Warsaw day, so a second
 * run the same day reminds nobody twice.
 */
export async function runDailyJobs(now = new Date()) {
  const reminders = await sendDueReminders(workspaceToday(now));
  const deliveries = await deliverPending(now);
  const pruned = await pruneDeliveries(now);
  return { reminders, deliveries, pruned };
}
