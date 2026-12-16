import { CardIcon, icons } from "./card-icon";
import type { ChatRemoval } from "./use-flawiusz-chat";

/** A stage to delete or a person to take off a project: nothing happens until the user confirms. */
export function RemovalCard({ removal, onConfirm }: { removal: ChatRemoval; onConfirm: () => void }) {
  const { kind, name, project, tasks, done, saving, error } = removal;
  const stage = kind === "stage";
  const count = `${tasks} ${tasks === 1 ? "task" : "tasks"}`;
  const hint = tasks === 0
    ? stage ? "It has no tasks. This cannot be undone." : "They have no tasks here and lose access to the project."
    : stage ? `Its ${count} will stay in the project, outside any stage.`
      : `They lose access to the project. Their ${count} here will be left unassigned.`;
  return <section className={`flawiusz-deletion${done ? " done" : ""}`} aria-label={stage ? "Stage to delete" : "Person to remove"}>
    <header>
      <CardIcon path={done ? icons.check : stage ? icons.bin : icons.personOff} />
      <div role="status">
        <p className="flawiusz-deletion-title">{done ? (stage ? "Stage deleted" : "Removed from the project") : stage ? "Delete this stage?" : "Remove from the project?"}</p>
        {!done && <p className="flawiusz-deletion-hint">{hint}</p>}
      </div>
    </header>
    <ul><li className={done ? "deleted" : undefined}><strong>{name}</strong><span>{project.name}</span></li></ul>
    {error && <p role="alert" className="flawiusz-error">{error}</p>}
    {!done && <footer>
      <button type="button" className="danger-button" disabled={saving} onClick={onConfirm}>
        {saving ? (stage ? "Deleting…" : "Removing…") : stage ? "Delete stage" : "Remove"}
      </button>
    </footer>}
  </section>;
}
