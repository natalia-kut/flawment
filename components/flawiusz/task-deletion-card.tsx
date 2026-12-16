import { CardIcon, icons } from "./card-icon";
import type { ChatTaskDeletion } from "./use-flawiusz-chat";

const count = (number: number) => `${number} ${number === 1 ? "task" : "tasks"}`;

/** Tasks to delete: nothing goes until the user clicks Delete. */
export function TaskDeletionCard({ deletion, onDelete }: { deletion: ChatTaskDeletion; onDelete: () => void }) {
  const deleted = deletion.deleted ?? [];
  const left = deletion.tasks.length - deleted.length;
  return <section className={`flawiusz-deletion${left ? "" : " done"}`} aria-label="Tasks to delete">
    <header>
      <CardIcon path={left ? icons.bin : icons.check} />
      <div role="status">
        <p className="flawiusz-deletion-title">{left ? `Delete ${count(left)}?` : `${count(deleted.length)} deleted`}</p>
        {left > 0 && <p className="flawiusz-deletion-hint">Comments and files go too. This cannot be undone.</p>}
      </div>
    </header>
    <ul>{deletion.tasks.map((task) => (
      <li key={task.id} className={deleted.includes(task.id) ? "deleted" : undefined}>
        <strong>{task.title}</strong>
        <span>{task.project.name}</span>
      </li>
    ))}</ul>
    {deletion.error && <p role="alert" className="flawiusz-error">{deletion.error}</p>}
    {left > 0 && <footer>
      <button type="button" className="danger-button" disabled={deletion.deleting} onClick={onDelete}>
        {deletion.deleting ? "Deleting…" : `Delete ${count(left)}`}
      </button>
    </footer>}
  </section>;
}
