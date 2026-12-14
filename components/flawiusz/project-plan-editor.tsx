"use client";

import { useState, type FormEvent } from "react";
import { projectPlanSchema, type ProjectPlan, type ProjectPlanProposal } from "@/lib/flawiusz/project-plan-schema";

type Assignee = ProjectPlanProposal["people"][number] & { username?: string };
type Task = ProjectPlan["tasks"][number];
const emptyTask: Task = { title: "", priority: "MEDIUM" };

export function ProjectPlanEditor({ plan, assignees, onSave, onCancel }: {
  plan: ProjectPlan;
  assignees: Assignee[];
  onSave: (edit: ProjectPlanProposal) => void;
  onCancel: () => void;
}) {
  const [tasks, setTasks] = useState(() => plan.tasks.map((task, key) => ({ key, task })));
  const [nextKey, setNextKey] = useState(plan.tasks.length);
  const [error, setError] = useState("");

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const value = (name: string) => String(data.get(name) ?? "");
    const updated = projectPlanSchema.safeParse({
      name: value("name"),
      description: value("description"),
      start_date: value("start_date"),
      end_date: value("end_date") || undefined,
      tasks: tasks.map(({ key }) => {
        const assignee = value(`assignee-${key}`);
        return {
          title: value(`title-${key}`),
          description: value(`description-${key}`),
          priority: value(`priority-${key}`),
          deadline: value(`deadline-${key}`) || undefined,
          assignee_id: assignee ? Number(assignee) : undefined,
          work_from: value(`from-${key}`) || undefined,
          work_to: value(`to-${key}`) || undefined,
        };
      }),
    });
    if (!updated.success) {
      setError("Check the project name, dates and task details.");
      return;
    }
    const annotated = updated.data.tasks.find((task) => task.assignee_id && (!task.work_from || !task.work_to));
    if (annotated) {
      setError(`Add a work window for “${annotated.title}” to check the assignee’s availability.`);
      return;
    }
    const ids = new Set(updated.data.tasks.map((task) => task.assignee_id));
    onSave({ plan: updated.data, people: assignees.filter(({ id }) => ids.has(id)).map(({ id, name }) => ({ id, name })) });
  }

  return <form className="workspace-form flawiusz-plan-editor" onSubmit={apply}>
    <label>Project name<input name="name" required maxLength={120} defaultValue={plan.name} /></label>
    <label>Description<textarea name="description" rows={3} maxLength={4000} defaultValue={plan.description} /></label>
    <div className="form-row">
      <label>Start date<input name="start_date" required type="date" defaultValue={plan.start_date} /></label>
      <label>End date<input name="end_date" type="date" defaultValue={plan.end_date} /></label>
    </div>
    {tasks.map(({ key, task }, index) => <fieldset className="flawiusz-plan-task-editor" key={key}>
      <legend>Task {index + 1}</legend>
      <label>Title<input name={`title-${key}`} required maxLength={150} defaultValue={task.title} /></label>
      <label>Description<textarea name={`description-${key}`} rows={2} maxLength={5000} defaultValue={task.description} /></label>
      <div className="form-row">
        <label>Priority<select name={`priority-${key}`} defaultValue={task.priority}>
          <option value="LOW">Low</option><option value="MEDIUM">Medium</option>
          <option value="HIGH">High</option><option value="URGENT">Urgent</option>
        </select></label>
        <label>Deadline<input name={`deadline-${key}`} type="date" defaultValue={task.deadline} /></label>
      </div>
      <label>Assignee<select name={`assignee-${key}`} defaultValue={task.assignee_id ?? ""}>
        <option value="">Unassigned</option>
        {assignees.map(({ id, name, username }) => <option value={id} key={id}>{name}{username ? ` (@${username})` : ""}</option>)}
      </select></label>
      <div className="form-row">
        <label>Work from<input name={`from-${key}`} type="date" defaultValue={task.work_from} /></label>
        <label>Work to<input name={`to-${key}`} type="date" defaultValue={task.work_to} /></label>
      </div>
      <button type="button" className="secondary-button" onClick={() => setTasks((current) => current.filter((item) => item.key !== key))}>Remove task {index + 1}</button>
    </fieldset>)}
    {tasks.length < 30 && <button type="button" className="secondary-button" onClick={() => {
      setTasks([...tasks, { key: nextKey, task: emptyTask }]);
      setNextKey(nextKey + 1);
    }}>Add task</button>}
    {error && <p role="alert" className="flawiusz-error">{error}</p>}
    <div className="flawiusz-plan-actions">
      <button type="button" className="secondary-button" onClick={onCancel}>Cancel edits</button>
      <button type="submit" className="primary-button">Apply edits</button>
    </div>
  </form>;
}
