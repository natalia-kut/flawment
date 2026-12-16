import { z } from "zod";
import { prepareMemberRemoval, prepareStageRemoval, RemovalError, type Removal } from "../removal";
import { defineTool, type ToolOutcome } from "./define";
import { recordId } from "./inputs";
import { refusable } from "./service-call";
import type { AgentEvent } from "../agent";

function showCard(removal: Removal, emit: (event: AgentEvent) => void): ToolOutcome {
  emit({ type: "removal", removal });
  return { content: `A card with a button to confirm is visible. Nothing has been removed yet. ${removal.tasks} tasks would stay in the project${removal.kind === "stage" ? ", outside any stage" : ", unassigned"}. The card says all this, so do not describe it or the button: finish with one short sentence at most.` };
}

export const deleteStage = defineTool({
  name: "delete_stage",
  description: "Shows a card to delete a project stage; its tasks stay in the project, outside any stage. Deletes nothing until the user confirms on it. Only for people who manage the project (can_manage). Get stage ids from get_project.",
  status: "Finding the stage…",
  input: z.object({ stage_id: recordId }),
  async run({ stage_id }, { actor }) {
    if (!actor) return { ok: false, error: "Sign in first." };
    return refusable(RemovalError, () => prepareStageRemoval(actor, stage_id));
  },
  show: showCard,
});

export const removeProjectMember = defineTool({
  name: "remove_project_member",
  description: "Shows a card to remove a person from a project; their tasks there stay, unassigned. Removes nobody until the user confirms on it. Only for people who manage the project (can_manage); only its owner removes coordinators. Get ids from get_project.",
  status: "Checking the project team…",
  input: z.object({ project_id: recordId, user_id: recordId }),
  async run({ project_id, user_id }, { actor }) {
    if (!actor) return { ok: false, error: "Sign in first." };
    return refusable(RemovalError, () => prepareMemberRemoval(actor, project_id, user_id));
  },
  show: showCard,
});
