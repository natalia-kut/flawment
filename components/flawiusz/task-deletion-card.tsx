import type { ChatTaskDeletion } from "./use-flawiusz-chat";

const count = (number: number) => `${number} ${number === 1 ? "task" : "tasks"}`;

/** Tasks to delete: nothing goes until the user clicks Delete. */
export function TaskDeletionCard({ deletion, onDelete }: { deletion: ChatTaskDeletion; onDelete: () => void }) {
  const deleted = deletion.deleted ?? [];
  const left = deletion.tasks.length - deleted.length;
  return <section className={`flawiusz-deletion${left ? "" : " done"}`} aria-label="Tasks to delete">
    <header>
      <span className="flawiusz-deletion-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d={left ? "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" : "M5 12.5l4.5 4.5L19 7.5"} />
        </svg>
      </span>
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
