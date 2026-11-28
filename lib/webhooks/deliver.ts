import { after } from "next/server";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/src/generated/prisma/client";
import type { NotificationType } from "@/src/generated/prisma/enums";
import { webhookBody, type WebhookMessage } from "./format";

/** After this many failed tries a delivery is given up; it stays listed with its error. */
export const MAX_ATTEMPTS = 5;
const BATCH = 25;
const TIMEOUT_MS = 5_000;
/** 15 minutes, 1 hour, 4 hours, 16 hours: on Vercel Hobby the daily cron picks up whatever is due. */
const backoff = (attempts: number) => 15 * 60_000 * 4 ** attempts;
const KEEP_DAYS = 30;

export type Send = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Puts a message in the outbox of every webhook of the project that follows
 * this event, inside the transaction that made the change. Nothing is sent
 * here: a slow or failing Slack must not hold up, or outlive, the save.
 */
export async function enqueueWebhooks(tx: Prisma.TransactionClient, projectId: number, event: NotificationType, message: WebhookMessage) {
  const hooks = await tx.webhook.findMany({ where: { project_id: projectId, events: { has: event } }, select: { id: true } });
  if (hooks.length === 0) return 0;
  await tx.webhookDelivery.createMany({ data: hooks.map(({ id }) => ({ webhook_id: id, message })) });
  return hooks.length;
}

/** Whether a project has any webhook for this event: building the message costs queries. */
export async function hasWebhooks(tx: Prisma.TransactionClient, projectId: number, event: NotificationType) {
  return (await tx.webhook.count({ where: { project_id: projectId, events: { has: event } } })) > 0;
}

/** Posts one message to a webhook; throws with a short reason when it is not accepted. */
export async function post(kind: "SLACK" | "DISCORD", url: string, message: WebhookMessage, send: Send = fetch) {
  const response = await send(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(webhookBody(kind, message)),
    // A redirect could lead the request anywhere: it counts as a failure.
    redirect: "manual",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`${kind === "SLACK" ? "Slack" : "Discord"} answered ${response.status}`);
}

/**
 * Sends what is due in the outbox. Each delivery is claimed first (its attempt
 * count must still be the one read), so the send after a save and the cron
 * never post the same message twice.
 */
export async function deliverPending(now = new Date(), send: Send = fetch) {
  const due = await prisma.webhookDelivery.findMany({
    where: { sent_at: null, attempts: { lt: MAX_ATTEMPTS }, next_attempt_at: { lte: now } },
    orderBy: { id: "asc" }, take: BATCH,
    select: { id: true, attempts: true, message: true, webhook: { select: { kind: true, url: true } } },
  });
  let sent = 0, failed = 0;
  for (const delivery of due) {
    const claimed = await prisma.webhookDelivery.updateMany({
      where: { id: delivery.id, attempts: delivery.attempts, sent_at: null },
      data: { attempts: delivery.attempts + 1, next_attempt_at: new Date(now.getTime() + backoff(delivery.attempts)) },
    });
    if (claimed.count !== 1) continue;
    try {
      await post(delivery.webhook.kind, delivery.webhook.url, delivery.message as WebhookMessage, send);
      await prisma.webhookDelivery.update({ where: { id: delivery.id }, data: { sent_at: new Date(), last_error: null } });
      sent++;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      await prisma.webhookDelivery.update({ where: { id: delivery.id }, data: { last_error: reason.slice(0, 300) } });
      failed++;
    }
  }
  return { sent, failed };
}

/** Clears sent and given-up deliveries after a month. */
export async function pruneDeliveries(now = new Date()) {
  const { count } = await prisma.webhookDelivery.deleteMany({
    where: { created_at: { lt: new Date(now.getTime() - KEEP_DAYS * 86_400_000) }, OR: [{ sent_at: { not: null } }, { attempts: { gte: MAX_ATTEMPTS } }] },
  });
  return count;
}

/**
 * Sends the outbox once the response is out, so the person saving does not
 * wait for Slack. Outside a request (scripts, tests) there is nothing to wait
 * for: the daily cron sends what is left.
 */
export function deliverSoon() {
  try {
    after(async () => {
      try {
        await deliverPending();
      } catch (error) {
        console.error("Webhook delivery failed", error);
      }
    });
  } catch {
    // Not in a request: the cron sends it.
  }
}
