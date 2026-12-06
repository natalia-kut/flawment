import { workspaceToday } from "@/lib/time-off/dates";

/** The morning run starts at this Warsaw hour; webhook retries are checked every tick. */
export const DAILY_HOUR = 6;
const TICK_MS = 15 * 60_000;
/** The first check waits until the server has started. */
const FIRST_TICK_MS = 30_000;

const hour = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Warsaw", hour: "numeric", hourCycle: "h23" });

/** The hour in Warsaw, 0–23. */
export const workspaceHour = (now: Date) => Number(hour.format(now));

/**
 * Whether the morning run is due: it is 6:00 or later in Warsaw and today has
 * not had one yet. A server started later in the day catches up at once.
 */
export const dailyRunDue = (now: Date, lastRunDay: string | null) =>
  workspaceHour(now) >= DAILY_HOUR && workspaceToday(now) !== lastRunDay;

/**
 * On Vercel its cron calls /api/cron/daily (vercel.json) and a function does
 * not stay running between requests, so the scheduler stays off there. It can
 * also be turned off with DAILY_JOBS=off, and never runs during `next build`.
 */
export const schedulerEnabled = (env: Record<string, string | undefined> = process.env) =>
  !env.VERCEL && env.DAILY_JOBS !== "off" && env.NEXT_PHASE !== "phase-production-build";

const globalForScheduler = globalThis as unknown as { flawmentScheduler?: boolean };

/**
 * Checks every 15 minutes while the server runs: once a day from 6:00 the
 * daily jobs, otherwise only webhook deliveries that are due to be retried.
 * A failed morning run (say, the database was down) is tried again next tick.
 */
export function startScheduler() {
  // Development reloads may call this again in the same process.
  if (globalForScheduler.flawmentScheduler) return;
  globalForScheduler.flawmentScheduler = true;

  let lastRunDay: string | null = null;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const now = new Date();
      if (dailyRunDue(now, lastRunDay)) {
        const { runDailyJobs } = await import("./daily");
        await runDailyJobs(now);
        lastRunDay = workspaceToday(now);
      } else {
        const { deliverPending } = await import("@/lib/webhooks/deliver");
        await deliverPending(now);
      }
    } catch (error) {
      console.error("Scheduled jobs failed", error);
    } finally {
      running = false;
    }
  };
  // unref: the timers never keep the process alive on their own.
  setTimeout(tick, FIRST_TICK_MS).unref();
  setInterval(tick, TICK_MS).unref();
}
