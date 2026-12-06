import type { Actor } from "@/lib/rbac";
import { serializable } from "@/lib/transaction";
import { PeopleError } from "./service";

/** Work not finished yet: what someone who leaves can no longer do. */
const OPEN = ["TO_DO", "IN_PROGRESS", "IN_REVIEW"] as const;

/**
 * A super admin deactivates an account instead of deleting it: its comments, files,
 * tasks and projects keep their author, but it cannot sign in and drops out of lists.
 * It is signed out at once, its tokens and password link stop working, it no longer
 * leads its team, and its open tasks become unassigned so someone else can take them.
 */
export async function deactivateAccount(actor: Actor, userId: number) {
  if (actor.role !== "SUPER_ADMIN") throw new PeopleError("Only administrators can deactivate accounts.");
  if (!Number.isSafeInteger(userId)) throw new PeopleError("Choose a person.");
  if (userId === actor.id) throw new PeopleError("You cannot deactivate your own account.");
  return serializable(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId }, select: { is_active: true, role: true } });
    if (!user) throw new PeopleError("This account no longer exists.");
    if (!user.is_active) throw new PeopleError("This account is already deactivated.");
    if (user.role === "SUPER_ADMIN" && await tx.user.count({ where: { role: "SUPER_ADMIN", is_active: true, id: { not: userId } } }) === 0) {
      throw new PeopleError("The workspace needs at least one active administrator.");
    }
    const { count: unassigned } = await tx.task.updateMany({ where: { assigned_to: userId, status: { in: [...OPEN] } }, data: { assigned_to: null } });
    await tx.session.deleteMany({ where: { user_id: userId } });
    await tx.apiToken.deleteMany({ where: { user_id: userId } });
    await tx.passwordLink.deleteMany({ where: { user_id: userId } });
    // Job title suggestions about them, or made by them as a lead, have no one left to act on.
    await tx.jobTitleRequest.deleteMany({ where: { status: "PENDING", OR: [{ user_id: userId }, { requested_by: userId }] } });
    // Their team stays recorded, for a reactivation; leading it does not.
    await tx.user.update({ where: { id: userId }, data: { is_active: false, deactivated_at: new Date(), team_lead: false } });
    return { unassigned };
  });
}

/** Lets a deactivated account sign in again with its old password. Unassigned tasks and a lead role stay as they are. */
export async function reactivateAccount(actor: Actor, userId: number) {
  if (actor.role !== "SUPER_ADMIN") throw new PeopleError("Only administrators can reactivate accounts.");
  if (!Number.isSafeInteger(userId)) throw new PeopleError("Choose a person.");
  return serializable(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId }, select: { is_active: true } });
    if (!user) throw new PeopleError("This account no longer exists.");
    if (user.is_active) throw new PeopleError("This account is already active.");
    await tx.user.update({ where: { id: userId }, data: { is_active: true, deactivated_at: null } });
  });
}
