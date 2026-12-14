"use server";

import { currentUser } from "@/lib/auth/session";
import { emailDraftInput, EmailError, sendEmailDraft } from "./email";

/**
 * Sends the email Flawiusz drafted, only when the user clicks Send on its card.
 * Recipients are checked again here: the card's data comes from the browser.
 */
export async function sendChatEmail(recipientIds: number[], subject: string, body: string) {
  const actor = await currentUser();
  if (!actor) return { ok: false as const, error: "Sign in to send email." };
  const input = emailDraftInput.safeParse({ recipient_ids: recipientIds, subject, body });
  if (!input.success) return { ok: false as const, error: "The email is incomplete or too long." };
  try {
    const result = await sendEmailDraft(actor, input.data);
    return { ok: true as const, ...result };
  } catch (error) {
    if (error instanceof EmailError) return { ok: false as const, error: error.message };
    console.error("Could not send chat email", error);
    return { ok: false as const, error: "The email could not be sent. Try again." };
  }
}
