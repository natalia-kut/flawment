import { createHash, timingSafeEqual } from "node:crypto";
import { sendDueReminders } from "@/lib/notifications/reminders";
import { deliverPending, pruneDeliveries } from "@/lib/webhooks/deliver";
import { workspaceToday } from "@/lib/time-off/dates";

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
 * Once a day (vercel.json; Vercel Hobby runs crons at most daily): deadline
 * reminders, then any webhook deliveries that failed or were left unsent,
 * then old deliveries are cleared away.
 */
export async function GET(request: Request) {
  if (!authorized(request)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const reminders = await sendDueReminders(workspaceToday());
  const deliveries = await deliverPending();
  const pruned = await pruneDeliveries();
  return Response.json({ reminders, deliveries, pruned }, { headers: { "cache-control": "no-store" } });
}
