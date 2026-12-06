import { createHash, timingSafeEqual } from "node:crypto";
import { runDailyJobs } from "@/lib/cron/daily";

// Reminders and retries may take a while; Hobby allows up to a minute.
export const maxDuration = 60;

/** Vercel's cron sends `Authorization: Bearer $CRON_SECRET`. Without a secret set, nobody gets in. */
function authorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  // Hashed first, so both sides have the same length for the constant-time comparison.
  const hash = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(hash(request.headers.get("authorization") ?? ""), hash(`Bearer ${secret}`));
}

/**
 * The daily jobs on request: Vercel's cron calls this once a day (vercel.json;
 * Hobby runs crons at most daily). Elsewhere the app's own scheduler runs them
 * (lib/cron/scheduler.ts), and this route is for running them by hand.
 */
export async function GET(request: Request) {
  if (!authorized(request)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  return Response.json(await runDailyJobs(), { headers: { "cache-control": "no-store" } });
}
