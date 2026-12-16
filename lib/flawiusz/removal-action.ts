"use server";

import { z } from "zod";
import { currentUser } from "@/lib/auth/session";
import { applyRemoval, RemovalError } from "./removal";
import { recordId } from "./tools/inputs";

const input = z.object({ kind: z.enum(["stage", "member"]), id: recordId, projectId: recordId });

/** Deletes the stage or removes the person on Flawiusz's card, only when the user confirms it there. */
export async function confirmRemoval(removal: z.infer<typeof input>) {
  const actor = await currentUser();
  if (!actor) return { ok: false as const, error: "Sign in first." };
  const parsed = input.safeParse(removal);
  if (!parsed.success) return { ok: false as const, error: "This cannot be removed." };
  try {
    await applyRemoval(actor, parsed.data);
    return { ok: true as const };
  } catch (error) {
    if (error instanceof RemovalError) return { ok: false as const, error: error.message };
    console.error("Could not remove from chat", error);
    return { ok: false as const, error: "Something went wrong. Try again." };
  }
}
