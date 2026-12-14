import Link from "next/link";
import { useState } from "react";
import { listProjectPlanAssignees } from "@/lib/flawiusz/project-plan-action";
import type { ProjectPlanProposal } from "@/lib/flawiusz/project-plan-schema";
import type { ChatProjectPlan } from "./use-flawiusz-chat";
import { ProjectPlanEditor } from "./project-plan-editor";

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

  if (assignees && !draft.savedId) return <section className="flawiusz-project-plan">
    <h3>Edit project plan</h3>
    <ProjectPlanEditor plan={plan} assignees={assignees} onCancel={() => setAssignees(null)} onSave={(updated) => {
      onEdit(updated);
      setAssignees(null);
    }} />
  </section>;

  return <section className="flawiusz-project-plan">
    <h3>{plan.name}</h3>
    {plan.description && <p>{plan.description}</p>}
    <p>Starts {plan.start_date}{plan.end_date ? ` · Ends ${plan.end_date}` : ""}</p>
    {people.length > 0 && <p>Assignees joining as contributors (except the owner): {people.map((person) => person.name).join(", ")}</p>}
    <details>
      <summary>{plan.tasks.length} {plan.tasks.length === 1 ? "task" : "tasks"} to review</summary>
      <ol>{plan.tasks.map((task, index) => <li key={index}>
        <strong>{task.title}</strong>
        {task.description && <p>{task.description}</p>}
        <p>{people.find((person) => person.id === task.assignee_id)?.name ?? "Unassigned"} · {task.priority.toLowerCase()} priority
          {task.deadline ? ` · Due ${task.deadline}` : ""}</p>
        {task.work_from && task.work_to && <p>Planned work: {task.work_from} to {task.work_to}</p>}
      </li>)}</ol>
    </details>
    {draft.error && <p role="alert" className="flawiusz-error">{draft.error}</p>}
    {error && <p role="alert" className="flawiusz-error">{error}</p>}
    {draft.savedId
      ? <Link className="secondary-button" href={`/?project=${draft.savedId}`} onNavigate={onOpen}>Open project</Link>
      : <div className="flawiusz-plan-actions">
        <button type="button" className="secondary-button" disabled={draft.saving || loading} onClick={() => void edit()}>{loading ? "Opening…" : "Edit plan"}</button>
        <button type="button" className="primary-button" disabled={draft.saving || loading} onClick={onCreate}>{draft.saving ? "Creating…" : "Create project"}</button>
      </div>}
  </section>;
}
