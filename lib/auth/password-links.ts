import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import type { Actor } from "@/lib/rbac";
import { serializable } from "@/lib/transaction";
import { cleanLine } from "@/lib/text";
import { hashPassword } from "./password";
import { isValidName, NAME_RULE } from "./names";
import { isValidEmail } from "./email";

/**
 * A super admin makes a one-time link to set a password. It is emailed when SMTP is
 * set up (see lib/mail), and shown to the admin to pass on by hand either way:
 * - INVITE: they created the account, which has no password until the link is used;
 * - RESET: someone forgot theirs. The old one works until the new one is set.
 * Like sessions, only the token's hash is stored.
 */
export class PasswordLinkError extends Error {}

/** The password of an account nobody has set one for yet: no hash matches it, so it cannot sign in. */
export const NO_PASSWORD = "none";
export const LINK_DAYS = { INVITE: 7, RESET: 1 } as const;
const TOKEN = /^[a-f0-9]{64}$/;
const digest = (token: string) => createHash("sha256").update(token).digest("hex");
const text = (data: FormData, name: string) => String(data.get(name) ?? "").trim();

function requireAdmin(actor: Actor) {
  if (actor.role !== "SUPER_ADMIN") throw new PasswordLinkError("Only administrators can do this.");
}

/** Replaces the person's link with a new one and returns its token, the only time it is known. */
async function issueLink(userId: number, kind: keyof typeof LINK_DAYS) {
  const token = randomBytes(32).toString("hex");
  const expires_at = new Date(Date.now() + LINK_DAYS[kind] * 86_400_000);
  await prisma.passwordLink.deleteMany({ where: { expires_at: { lte: new Date() } } });
  await prisma.passwordLink.upsert({
    where: { user_id: userId },
    create: { token_hash: digest(token), user_id: userId, kind, expires_at },
    update: { token_hash: digest(token), kind, expires_at, created_at: new Date() },
  });
  return { token, kind, expires_at };
}

/** A super admin creates someone's account (with no password yet) and gets the invitation link for it. */
export async function inviteAccount(actor: Actor, data: FormData) {
  requireAdmin(actor);
  if (!(data instanceof FormData)) throw new PasswordLinkError("Fill in the form and try again.");
  const username = text(data, "username").toLowerCase();
  const email = text(data, "email").toLowerCase();
  const first_name = cleanLine(text(data, "first_name"));
  const last_name = cleanLine(text(data, "last_name"));
  // The same rules as registration, so the person could have made this account themselves.
  if (!first_name || !last_name || first_name.length > 80 || last_name.length > 80) throw new PasswordLinkError("Enter a first and last name (up to 80 characters each).");
  if (!isValidName(first_name) || !isValidName(last_name)) throw new PasswordLinkError(NAME_RULE);
  if (!isValidEmail(email)) throw new PasswordLinkError("Enter a valid email address.");
  if (!/^[a-z0-9_.-]{3,40}$/.test(username)) throw new PasswordLinkError("Username must be 3–40 letters, numbers, dots, underscores or hyphens.");
  const teamText = text(data, "team_id");
  const team_id = teamText ? Number(teamText) : null;
  if (team_id !== null && !Number.isSafeInteger(team_id)) throw new PasswordLinkError("This team no longer exists.");

  const user = await serializable(async (tx) => {
    if (team_id !== null && !await tx.team.findUnique({ where: { id: team_id }, select: { id: true } })) throw new PasswordLinkError("This team no longer exists.");
    if (await tx.user.findFirst({ where: { OR: [{ email }, { username }] }, select: { id: true } })) {
      throw new PasswordLinkError("That email address or username is already registered.");
    }
    return tx.user.create({ data: { username, email, first_name, last_name, team_id, password: NO_PASSWORD, role: "USER" }, select: { id: true } });
  });
  return { userId: user.id, email, first_name, username, ...await issueLink(user.id, "INVITE") };
}

/**
 * A new link for someone: a reset when they have a password, or a fresh invitation
 * when they never set one (the first link expired or was lost).
 */
export async function createPasswordLink(actor: Actor, userId: number) {
  requireAdmin(actor);
  if (!Number.isSafeInteger(userId)) throw new PasswordLinkError("Choose a person.");
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { is_active: true, password: true, email: true, first_name: true, username: true } });
  if (!user?.is_active) throw new PasswordLinkError("This person no longer has an active account.");
  const { email, first_name, username } = user;
  return { email, first_name, username, ...await issueLink(userId, user.password === NO_PASSWORD ? "INVITE" : "RESET") };
}

/**
 * A super admin takes back an invitation: the account, which never had a password, is
 * deleted with its link, so the link stops working. Accounts in use cannot be removed here.
 */
export async function cancelInvitation(actor: Actor, userId: number) {
  requireAdmin(actor);
  if (!Number.isSafeInteger(userId)) throw new PasswordLinkError("Choose a person.");
  try {
    // The condition is part of the delete, so someone setting their password at that moment keeps the account.
    const { count } = await prisma.user.deleteMany({ where: { id: userId, password: NO_PASSWORD, role: "USER" } });
    if (!count) throw new PasswordLinkError("They have already set a password, so the invitation cannot be revoked.");
  } catch (error) {
    // Work that cannot be unlinked from them (a project they own, a task they created).
    if (error && typeof error === "object" && "code" in error && error.code === "P2003") {
      throw new PasswordLinkError("They already have work in Flawment, so the account cannot be deleted.");
    }
    throw error;
  }
}

/** What the link's page shows: whose it is, or null when it is unknown, used or expired. */
export async function findPasswordLink(token: unknown) {
  if (typeof token !== "string" || !TOKEN.test(token)) return null;
  const link = await prisma.passwordLink.findUnique({
    where: { token_hash: digest(token) },
    select: { kind: true, expires_at: true, user: { select: { first_name: true, email: true, username: true, is_active: true } } },
  });
  if (!link || link.expires_at <= new Date() || !link.user.is_active) return null;
  return { kind: link.kind, first_name: link.user.first_name, email: link.user.email, username: link.user.username };
}

/**
 * Sets the password from a link, once. Signs the person out everywhere and revokes
 * their access tokens, as changing a password does: whoever knew the old one is out.
 */
export async function setPasswordFromLink(data: FormData): Promise<{ error: string } | { userId: number }> {
  if (!(data instanceof FormData)) return { error: "Fill in the form and try again." };
  const token = text(data, "token");
  const password = String(data.get("password") ?? "");
  if (password.length < 10 || password.length > 128) return { error: "Use a password between 10 and 128 characters." };
  if (password !== String(data.get("confirm_password") ?? "")) return { error: "Passwords do not match." };
  const expired = { error: "This link has expired or was already used. Ask an administrator for a new one." };
  if (!TOKEN.test(token)) return expired;
  const hash = await hashPassword(password);
  const userId = await prisma.$transaction(async (tx) => {
    const link = await tx.passwordLink.findUnique({ where: { token_hash: digest(token) }, select: { user_id: true, user: { select: { is_active: true, email: true } } } });
    // Deleting it first makes the link single-use even when two tabs submit at once.
    const { count } = await tx.passwordLink.deleteMany({ where: { token_hash: digest(token), expires_at: { gt: new Date() } } });
    if (!link || !count || !link.user.is_active) return null;
    await tx.user.update({ where: { id: link.user_id }, data: { password: hash } });
    await tx.session.deleteMany({ where: { user_id: link.user_id } });
    await tx.apiToken.deleteMany({ where: { user_id: link.user_id } });
    // Failed sign-ins before the reset no longer hold the person back.
    await tx.loginAttempt.deleteMany({ where: { key: createHash("sha256").update(link.user.email).digest("hex") } });
    return link.user_id;
  });
  return userId === null ? expired : { userId };
}
