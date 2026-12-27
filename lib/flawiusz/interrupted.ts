// A reply that stopped halfway (an error, Stop, a reload) may already have changed the workspace.
// Asking the same question again would make those changes twice.

type Progress = {
  /** A change was being saved when the last event came. */
  saving?: boolean;
  toolActivity?: { name: string; label?: string; changed?: boolean }[];
};

export function mayHaveSaved(message: Progress) {
  return Boolean(message.saving || message.toolActivity?.some((step) => step.changed));
}

/** For the model on the next turn: what the unfinished reply had already done. */
export function interruptedNote(message: Progress) {
  const saved = (message.toolActivity ?? []).filter((step) => step.changed).map((step) => step.label ?? step.name);
  return [
    "This reply was cut off before it was finished.",
    ...(saved.length ? [`Already saved, do not do it again: ${saved.join("; ")}.`] : []),
    ...(message.saving ? ["One more change may have been saved too: look it up before making it again."] : []),
  ].join(" ");
}
