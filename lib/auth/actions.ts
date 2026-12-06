"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { actionError } from "@/lib/action-error";
import { ApiTokenError, createApiToken, deleteAllApiTokens, deleteApiToken } from "./api-tokens";
import { registerAccount, authenticate, changePassword } from "./service";
import { createSession, currentSessionHash, currentUser, deleteSession, endOtherSessions, SESSION_ENDED } from "./session";
import { safeReturnPath } from "./return-path";
import { cancelInvitation, createPasswordLink, inviteAccount, PasswordLinkError, setPasswordFromLink } from "./password-links";
import { appUrl } from "@/lib/app-url";
import { mailConfigured, sendMail } from "@/lib/mail/send";
import { passwordLinkMail } from "@/lib/mail/password-link-mail";

export type AuthState = { error?: string };
export async function register(_state: AuthState, data: FormData): Promise<AuthState> {
  const result = await registerAccount(data);
  if (result.error !== undefined) return { error: result.error };
  await createSession(result.userId);
  redirect(safeReturnPath(data.get("next")));
}

export async function login(_state: AuthState, data: FormData): Promise<AuthState> {
  const result = await authenticate(data);
  if (result.error !== undefined) return { error: result.error };
  await createSession(result.userId);
  redirect(safeReturnPath(data.get("next")));
}

export type PasswordState = { error?: string; message?: string };

/** Changes your password, and signs you out on every other device: whoever knew the old one is out. */
export async function changePasswordAction(_state: PasswordState, data: FormData): Promise<PasswordState> {
  const user = await currentUser();
  if (!user) return { error: SESSION_ENDED };
  const result = await changePassword(user.id, data);
  if ("error" in result) return { error: result.error };
  const ended = await endOtherSessions(user.id, await currentSessionHash());
  const revoked = await deleteAllApiTokens(user.id);
  if (revoked) revalidatePath("/");
  const parts = [
    ended && `signed out on ${ended} other ${ended === 1 ? "device" : "devices"}`,
    revoked && `${revoked} access ${revoked === 1 ? "token was" : "tokens were"} revoked`,
  ].filter(Boolean);
  return { message: parts.length ? `Password changed: ${parts.join(", and ")}.` : "Password changed." };
}

/** Signs you out everywhere but here: a lost phone, a shared computer. */
export async function endOtherSessionsAction(): Promise<PasswordState> {
  const user = await currentUser();
  if (!user) return { error: SESSION_ENDED };
  const ended = await endOtherSessions(user.id, await currentSessionHash());
  return { message: ended ? `Signed out on ${ended} other ${ended === 1 ? "device" : "devices"}.` : "You were not signed in anywhere else." };
}

/** Ends this session. The page then loads /login afresh, so nothing of the account stays in it. */
export async function logout() {
  await deleteSession();
}

export type ApiTokenState = { error?: string; token?: string; calendar?: boolean };

/** Creates an access token; the answer carries it in full, the only time it is shown. */
export async function createApiTokenAction(_state: ApiTokenState, data: FormData): Promise<ApiTokenState> {
  const user = await currentUser();
  if (!user) return { error: SESSION_ENDED };
  try {
    const { token, scopes } = await createApiToken(user.id, data);
    revalidatePath("/");
    return { token, calendar: scopes.includes("CALENDAR") };
  } catch (error) {
    return { error: actionError(error, ApiTokenError, "The token could not be created. Please try again.") };
  }
}

/** Revokes one of your access tokens: tools using it stop working at once. */
export async function deleteApiTokenAction(id: number): Promise<{ error?: string }> {
  const user = await currentUser();
  if (!user) return { error: SESSION_ENDED };
  if (!Number.isInteger(id)) return { error: "This token no longer exists." };
  await deleteApiToken(user.id, id);
  revalidatePath("/");
  return {};
}

export type PasswordLinkState = {
  error?: string; token?: string; kind?: "INVITE" | "RESET"; expires?: string; name?: string;
  /** The address the link was emailed to; `mailFailed` when sending was tried and failed. */
  emailedTo?: string; mailFailed?: boolean;
};
type IssuedLink = { token: string; kind: "INVITE" | "RESET"; expires_at: Date; email: string; first_name: string; username: string };

/**
 * Emails the link when SMTP is set up. The admin sees the link either way, so a mail
 * server that is down only means passing it on by hand.
 */
async function deliver(link: IssuedLink): Promise<PasswordLinkState> {
  const state: PasswordLinkState = { token: link.token, kind: link.kind, expires: link.expires_at.toISOString(), name: link.first_name };
  if (!mailConfigured()) return state;
  try {
    await sendMail(passwordLinkMail({
      kind: link.kind, to: link.email, firstName: link.first_name, username: link.username,
      url: `${appUrl()}/set-password?token=${link.token}`, expires: link.expires_at,
    }));
    return { ...state, emailedTo: link.email };
  } catch (error) {
    console.error("The password link email could not be sent.", error);
    return { ...state, mailFailed: true };
  }
}

/** A super admin creates an account and gets the link that lets its owner set a password. */
export async function inviteAction(_state: PasswordLinkState, data: FormData): Promise<PasswordLinkState> {
  const actor = await currentUser();
  if (!actor) return { error: SESSION_ENDED };
  try {
    const link = await inviteAccount(actor, data);
    revalidatePath("/");
    return await deliver(link);
  } catch (error) {
    return { error: actionError(error, PasswordLinkError, "The account could not be created. Please try again.") };
  }
}

/** A super admin makes a new one-time link for someone: a reset, or the invitation again. */
export async function passwordLinkAction(userId: number): Promise<PasswordLinkState> {
  const actor = await currentUser();
  if (!actor) return { error: SESSION_ENDED };
  try {
    return await deliver(await createPasswordLink(actor, userId));
  } catch (error) {
    return { error: actionError(error, PasswordLinkError, "The link could not be created. Please try again.") };
  }
}

/** A super admin takes back an invitation: the unused account and its link are deleted. */
export async function cancelInvitationAction(userId: number): Promise<{ error?: string }> {
  const actor = await currentUser();
  if (!actor) return { error: SESSION_ENDED };
  try {
    await cancelInvitation(actor, userId);
  } catch (error) {
    return { error: actionError(error, PasswordLinkError, "The invitation could not be revoked. Please try again.") };
  }
  revalidatePath("/");
  return {};
}

/** Sets a password from a one-time link, then signs the person in here. */
export async function setPasswordAction(_state: AuthState, data: FormData): Promise<AuthState> {
  const result = await setPasswordFromLink(data);
  if ("error" in result) return { error: result.error };
  await createSession(result.userId);
  redirect("/");
}
