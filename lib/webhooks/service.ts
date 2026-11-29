import { prisma } from "@/lib/prisma";
import { can, type Actor } from "@/lib/rbac";
import { appUrl } from "@/lib/app-url";
import { cleanLine } from "@/lib/text";
import { serializable } from "@/lib/transaction";
import { post, type Send } from "./deliver";
import { MAX_WEBHOOK_NAME, MAX_WEBHOOKS, webhookEvents, webhookKind, type WebhookEvent, type WebhookSummary } from "./limits";

export class WebhookError extends Error {}

function recordId(value: FormDataEntryValue | null) {
  const text = String(value ?? "");
  if (!/^[1-9]\d*$/.test(text) || !Number.isSafeInteger(Number(text))) throw new WebhookError("Invalid record ID.");
  return Number(text);
}

function readEvents(data: FormData) {
  const chosen = [...new Set(data.getAll("events").map(String))];
  if (chosen.some((event) => !webhookEvents.includes(event as WebhookEvent))) throw new WebhookError("Choose events from the list.");
  if (chosen.length === 0) throw new WebhookError("Choose at least one event for the channel.");
  return chosen as WebhookEvent[];
}

/**
 * Those who may change the project (owner, coordinators, super admins) decide
 * what leaves it for a channel, whose members may not be on the project.
 */
async function requireManager(actor: Actor, projectId: number) {
  const member = await prisma.projectMembership.findUnique({
    where: { project_id_user_id: { project_id: projectId, user_id: actor.id } }, select: { role: true },
  });
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { id: true, name: true } });
  if (!project || !can(member?.role ?? null, "project:update", actor.role)) {
    throw new WebhookError("Only the project's owner or coordinators can manage its channels.");
  }
  return project;
}

/** The address's last characters: enough to tell webhooks apart, not enough to use one. */
const urlEnd = (url: string) => "…" + url.slice(-6);

export async function listWebhooks(actor: Actor, projectId: number): Promise<WebhookSummary[]> {
  await requireManager(actor, projectId);
  const hooks = await prisma.webhook.findMany({
    where: { project_id: projectId }, orderBy: { id: "asc" },
    select: {
      id: true, kind: true, name: true, url: true, events: true,
      deliveries: { where: { attempts: { gt: 0 } }, orderBy: { id: "desc" }, take: 1, select: { created_at: true, sent_at: true, last_error: true } },
    },
  });
  return hooks.map(({ url, deliveries: [last], events, ...hook }) => ({
    ...hook, urlEnd: urlEnd(url),
    events: events.filter((event): event is WebhookEvent => webhookEvents.includes(event as WebhookEvent)),
    lastDelivery: last ? { at: (last.sent_at ?? last.created_at).toISOString(), ok: last.sent_at !== null, error: last.last_error } : null,
  }));
}

export async function createWebhook(actor: Actor, data: FormData) {
  const projectId = recordId(data.get("project_id"));
  await requireManager(actor, projectId);
  const name = cleanLine(String(data.get("name") ?? ""));
  if (!name || name.length > MAX_WEBHOOK_NAME) throw new WebhookError(`Name the channel in up to ${MAX_WEBHOOK_NAME} characters, such as #design.`);
  const url = String(data.get("url") ?? "").trim();
  const kind = webhookKind(url);
  if (!kind) throw new WebhookError("Paste a Slack (https://hooks.slack.com/services/…) or Discord (https://discord.com/api/webhooks/…) webhook address.");
  const events = readEvents(data);
  return serializable(async (tx) => {
    const existing = await tx.webhook.findMany({ where: { project_id: projectId }, select: { url: true } });
    if (existing.some((hook) => hook.url === url)) throw new WebhookError("This channel is already connected to the project.");
    if (existing.length >= MAX_WEBHOOKS) throw new WebhookError(`A project can have up to ${MAX_WEBHOOKS} channels. Remove one first.`);
    return tx.webhook.create({ data: { project_id: projectId, kind, name, url, events, created_by: actor.id }, select: { id: true } });
  });
}

async function ownWebhook(actor: Actor, id: number) {
  const hook = await prisma.webhook.findUnique({ where: { id }, select: { id: true, project_id: true, kind: true, url: true, name: true } });
  if (!hook) throw new WebhookError("This channel is no longer connected.");
  const project = await requireManager(actor, hook.project_id);
  return { hook, project };
}

export async function updateWebhookEvents(actor: Actor, data: FormData) {
  const { hook } = await ownWebhook(actor, recordId(data.get("webhook_id")));
  await prisma.webhook.update({ where: { id: hook.id }, data: { events: readEvents(data) } });
}

/** Disconnects a channel; messages waiting for it go too. */
export async function deleteWebhook(actor: Actor, id: number) {
  const { hook } = await ownWebhook(actor, id);
  await prisma.webhook.delete({ where: { id: hook.id } });
}

/** Posts a hello right away, so whoever set it up sees at once whether the address works. */
export async function testWebhook(actor: Actor, id: number, send?: Send) {
  const { hook, project } = await ownWebhook(actor, id);
  const base = appUrl();
  try {
    await post(hook.kind, hook.url, {
      project: project.name, projectUrl: `${base}/?project=${project.id}`,
      lines: [{ text: "Flawment is connected. This channel will hear about", what: project.name, url: `${base}/?project=${project.id}` }],
    }, send);
    return { ok: true as const };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error && error.name !== "TimeoutError" ? error.message : "The channel did not answer in time." };
  }
}
