import type { NotificationType, WebhookKind } from "@/src/generated/prisma/enums";

// Shared by the webhook service and the project page, so the page needs no server code.

export const MAX_WEBHOOKS = 5;
export const MAX_WEBHOOK_NAME = 60;

/** The events a channel can follow, in the order the form lists them. */
export const webhookEventLabels = {
  TASK_ASSIGNED: "A task is assigned",
  TASK_STATUS: "A task changes status",
  TASK_COMMENT: "A task gets a comment",
  PROJECT_ADDED: "Someone joins the project",
  TASK_DUE: "Daily deadline reminders",
} as const satisfies Partial<Record<NotificationType, string>>;
export type WebhookEvent = keyof typeof webhookEventLabels;
export const webhookEvents = Object.keys(webhookEventLabels) as WebhookEvent[];
export const DEFAULT_WEBHOOK_EVENTS: WebhookEvent[] = ["TASK_ASSIGNED", "TASK_STATUS", "TASK_DUE"];

/**
 * Only Slack's and Discord's own webhook addresses: nothing else can be made to
 * receive requests from the server, such as an address inside its network.
 */
const patterns: Record<WebhookKind, RegExp> = {
  SLACK: /^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9]+\/[A-Za-z0-9]+\/[A-Za-z0-9]+$/,
  DISCORD: /^https:\/\/(?:discord\.com|discordapp\.com)\/api\/webhooks\/\d+\/[\w-]+$/,
};

export function webhookKind(url: string): WebhookKind | null {
  return (Object.keys(patterns) as WebhookKind[]).find((kind) => patterns[kind].test(url)) ?? null;
}

export const webhookKindLabels: Record<WebhookKind, string> = { SLACK: "Slack", DISCORD: "Discord" };

export type WebhookSummary = {
  id: number; kind: WebhookKind; name: string; urlEnd: string; events: WebhookEvent[];
  lastDelivery: { at: string; ok: boolean; error: string | null } | null;
};
