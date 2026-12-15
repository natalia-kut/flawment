"use server";

import { z } from "zod";
import { currentUser } from "@/lib/auth/session";
import { deleteTask, TaskError } from "@/lib/tasks/service";
import { form } from "./tools/service-call";
import { recordId } from "./tools/inputs";

const input = z.array(z.object({ id: recordId, project_id: recordId })).min(1).max(20);

/** Deletes the tasks on Flawiusz's card, only when the user clicks Delete. The task service checks each one again. */
export async function deleteChatTasks(tasks: { id: number; project_id: number }[]) {
  const actor = await currentUser();
  if (!actor) return { ok: false as const, error: "Sign in to delete tasks." };
  const parsed = input.safeParse(tasks);
  if (!parsed.success) return { ok: false as const, error: "Choose between 1 and 20 tasks." };
  const deleted: number[] = [];
  let error: string | undefined;
  for (const task of parsed.data) {
    try {
      await deleteTask(actor, form({ task_id: task.id, project_id: task.project_id }));
      deleted.push(task.id);
    } catch (failure) {
      if (!(failure instanceof TaskError)) console.error("Could not delete a task from chat", failure);
      error = failure instanceof TaskError ? failure.message : "Could not delete the task. Please try again.";
    }
  }
  return { ok: true as const, deleted, error };
}
