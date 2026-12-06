"use server";

import { revalidatePath } from "next/cache";
import { currentUser, SESSION_ENDED } from "@/lib/auth/session";
import { updatePerson, setJobTitleCanLead, PeopleError } from "./service";
import { actionError } from "@/lib/action-error";
import { deactivateAccount, reactivateAccount } from "./accounts";

export type PersonState = { error?: string; success?: boolean };

export async function personAction(_state: PersonState, data: FormData): Promise<PersonState> {
  // Not requireUser: its redirect to /login would throw away what the person was editing.
  const actor = await currentUser();
  if (!actor) return { error: SESSION_ENDED };
  try {
    await updatePerson(actor, data);
  } catch (error) {
    // The page may be out of date (someone else changed or removed this): show what is saved now.
    revalidatePath("/");
    return { error: actionError(error, PeopleError, "These details could not be saved. Refresh and try again.") };
  }
  revalidatePath("/");
  return { success: true };
}

export async function jobTitleAction(_state: PersonState, data: FormData): Promise<PersonState> {
  // Not requireUser: its redirect to /login would throw away what the person was editing.
  const actor = await currentUser();
  if (!actor) return { error: SESSION_ENDED };
  try {
    await setJobTitleCanLead(actor, data);
  } catch (error) {
    // The page may be out of date (someone else changed or removed this): show what is saved now.
    revalidatePath("/");
    return { error: actionError(error, PeopleError, "This job title could not be saved. Refresh and try again.") };
  }
  revalidatePath("/");
  return { success: true };
}

/** Deactivates someone's account; the answer says how many open tasks became unassigned. */
export async function deactivateAction(userId: number): Promise<{ error?: string; unassigned?: number }> {
  const actor = await currentUser();
  if (!actor) return { error: SESSION_ENDED };
  try {
    const { unassigned } = await deactivateAccount(actor, userId);
    revalidatePath("/");
    return { unassigned };
  } catch (error) {
    revalidatePath("/");
    return { error: actionError(error, PeopleError, "The account could not be deactivated. Refresh and try again.") };
  }
}

/** Lets a deactivated account sign in again. */
export async function reactivateAction(userId: number): Promise<{ error?: string }> {
  const actor = await currentUser();
  if (!actor) return { error: SESSION_ENDED };
  try {
    await reactivateAccount(actor, userId);
  } catch (error) {
    revalidatePath("/");
    return { error: actionError(error, PeopleError, "The account could not be reactivated. Refresh and try again.") };
  }
  revalidatePath("/");
  return {};
}
