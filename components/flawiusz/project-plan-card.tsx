import Link from "next/link";
import { useState } from "react";
import { listProjectPlanAssignees } from "@/lib/flawiusz/project-plan-action";
import type { ProjectPlanProposal } from "@/lib/flawiusz/project-plan-schema";
import type { ChatProjectPlan } from "./use-flawiusz-chat";
import { CardIcon, icons } from "./card-icon";
import { ProjectPlanEditor } from "./project-plan-editor";

const dayFormat = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
/** "Fri 22 Jan 2027": the weekday shows at once when a date falls on a weekend. */
const showDay = (value: string) => dayFormat.format(new Date(value)).replace(",", "");
const priorities = { LOW: "Low", MEDIUM: "Medium", HIGH: "High", URGENT: "Urgent" };

export function ProjectPlanCard({ draft, onCreate, onOpen, onEdit }: {
  draft: ChatProjectPlan;
  onCreate: () => void;
  onOpen?: () => void;
  onEdit: (edit: ProjectPlanProposal) => void;
}) {
  const { plan, people } = draft;
  const [assignees, setAssignees] = useState<(ProjectPlanProposal["people"][number] & { username?: string })[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function edit() {
    setLoading(true);
    setError("");
    try {
      const result = await listProjectPlanAssignees();
      if (!result.ok) {
        setError(result.error);
        return;
      }
      const availableIds = new Set(result.people.map(({ id }) => id));
      setAssignees([...result.people, ...people.filter(({ id }) => !availableIds.has(id))]);
    } catch {
      setError("The plan editor could not open. Try again.");
    } finally {
      setLoading(false);
    }
  }

  if (assignees && !draft.savedId) return <section className="flawiusz-project-plan editing">
    <h3>Edit project plan</h3>
    <ProjectPlanEditor plan={plan} assignees={assignees} onCancel={() => setAssignees(null)} onSave={(updated) => {
      onEdit(updated);
      setAssignees(null);
    }} />
  </section>;

  const unassigned = plan.tasks.some((task) => !task.assignee_id);
  return <section className={`flawiusz-card flawiusz-project-plan${draft.savedId ? " done" : ""}`} aria-label={`Project plan: ${plan.name}`}>
    <header>
      <CardIcon path={draft.savedId ? icons.check : icons.project} />
      <div>
        <p className="flawiusz-card-title">{plan.name}</p>
        <p className="flawiusz-card-hint">{draft.savedId ? "Project created" : "Draft, not saved yet"}</p>
      </div>
    </header>
    <div className="flawiusz-card-body">
      {plan.description && <p>{plan.description}</p>}
      <dl>
        <div><dt>Dates</dt><dd>{showDay(plan.start_date)}{plan.end_date ? ` – ${showDay(plan.end_date)}` : ", no end date"}</dd></div>
        {people.length > 0 && <div><dt>People</dt><dd>{people.map((person) => person.name).join(", ")}</dd></div>}
      </dl>
    </div>
    {plan.tasks.length > 0 && <ol>{plan.tasks.map((task, index) => <li key={index}>
      <div className="flawiusz-plan-task">
        <strong>{task.title}</strong>
        {task.description && <p>{task.description}</p>}
        <p className="flawiusz-plan-meta">
          <span className="flawiusz-plan-priority" data-priority={task.priority}>{priorities[task.priority]}</span>
          <span>{people.find((person) => person.id === task.assignee_id)?.name ?? "Unassigned"}</span>
          {task.work_from && task.work_to && <span>Work {showDay(task.work_from)} – {showDay(task.work_to)}</span>}
        </p>
      </div>
      {task.deadline && <span className="flawiusz-plan-due">{showDay(task.deadline)}</span>}
    </li>)}</ol>}
    {draft.error && <p role="alert" className="flawiusz-error">{draft.error}</p>}
    {error && <p role="alert" className="flawiusz-error">{error}</p>}
    <footer>
      {draft.savedId
        ? <Link className="secondary-button" href={`/?project=${draft.savedId}`} onNavigate={onOpen}>Open project</Link>
        : <>
          <span className="flawiusz-card-hint">{people.length > 0 ? "Assigned people join the project." : unassigned ? "You can assign people later." : ""}</span>
          <button type="button" className="secondary-button" disabled={draft.saving || loading} onClick={() => void edit()}>{loading ? "Opening…" : "Edit plan"}</button>
          <button type="button" className="primary-button" disabled={draft.saving || loading} onClick={onCreate}>{draft.saving ? "Creating…" : "Create project"}</button>
        </>}
    </footer>
  </section>;
}
