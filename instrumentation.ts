/**
 * Runs once when the server starts. Starts the scheduler for deadline
 * reminders and webhook retries, except on Vercel, whose cron calls
 * /api/cron/daily instead (see lib/cron/scheduler.ts).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { schedulerEnabled, startScheduler } = await import("./lib/cron/scheduler");
  if (schedulerEnabled()) startScheduler();
}
