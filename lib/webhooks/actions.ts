"use server";

import { currentUser, SESSION_ENDED } from "@/lib/auth/session";
import { actionError } from "@/lib/action-error";
import type { WebhookSummary } from "./limits";
import { createWebhook, deleteWebhook, listWebhooks, testWebhook, updateWebhookEvents, WebhookError } from "./service";

// Not requireUser: its redirect to /login would throw away what the person typed.

export async function listWebhooksAction(projectId: number): Promise<{ error?: string; webhooks?: WebhookSummary[] }> {
  const user = await currentUser();
  if (!user) return { error: SESSION_ENDED };
  try {
    return { webhooks: await listWebhooks(user, projectId) };
  } catch (error) {
    return { error: actionError(error, WebhookError, "The channels could not be loaded. Please try again.") };
  }
}

export type WebhookState = { error?: string; saved?: boolean };

export async function createWebhookAction(_state: WebhookState, data: FormData): Promise<WebhookState> {
  const user = await currentUser();
  if (!user) return { error: SESSION_ENDED };
  try {
    await createWebhook(user, data);
    return { saved: true };
  } catch (error) {
    return { error: actionError(error, WebhookError, "The channel could not be connected. Please try again.") };
  }
}

export async function updateWebhookEventsAction(data: FormData): Promise<WebhookState> {
  const user = await currentUser();
  if (!user) return { error: SESSION_ENDED };
  try {
    await updateWebhookEvents(user, data);
    return { saved: true };
  } catch (error) {
    return { error: actionError(error, WebhookError, "The events could not be saved. Please try again.") };
  }
}

export async function deleteWebhookAction(id: number): Promise<WebhookState> {
  const user = await currentUser();
  if (!user) return { error: SESSION_ENDED };
  try {
    await deleteWebhook(user, id);
    return { saved: true };
  } catch (error) {
    return { error: actionError(error, WebhookError, "The channel could not be removed. Please try again.") };
  }
}

export async function testWebhookAction(id: number): Promise<{ error?: string; ok?: boolean }> {
  const user = await currentUser();
  if (!user) return { error: SESSION_ENDED };
  try {
    const result = await testWebhook(user, id);
    return result.ok ? { ok: true } : { error: `The test message was not delivered: ${result.error}.` };
  } catch (error) {
    return { error: actionError(error, WebhookError, "The test message could not be sent. Please try again.") };
  }
}
