import { z } from "zod";
import { prepareTaskDeletion, TaskDeletionError } from "../task-deletion";
import { defineTool } from "./define";
import { recordId } from "./inputs";
import { refusable } from "./service-call";

export const deleteTasks = defineTool({
  name: "delete_tasks",
  description: "Shows a card to permanently delete 1 to 20 tasks, with their comments and files. Deletes nothing until the user clicks Delete on it. Contributors may delete only tasks they added.",
  status: "Finding what to delete…",
  input: z.object({ task_ids: z.array(recordId).min(1).max(20) }),
  async run({ task_ids }, { actor }) {
    if (!actor) return { ok: false, error: "Sign in first." };
    return refusable(TaskDeletionError, () => prepareTaskDeletion(actor, task_ids));
  },
  show(deletion, emit) {
    emit({ type: "task-deletion", deletion });
    return { content: "The card with a Delete button is visible. Nothing has been deleted yet. The card says all this, so do not describe it or the button: finish with one short sentence at most." };
  },
});
