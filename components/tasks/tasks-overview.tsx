"use client";

import Link from "next/link";
import TaskDetailsDialog, { TaskDialogColumns } from "./task-details-dialog";
import TaskDetailsForm from "./task-details-form";
import { formatTaskDeadline, taskPriorityLabels, taskStatusLabels } from "@/lib/tasks/labels";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { useRouter, useSearchParams, type ReadonlyURLSearchParams } from "next/navigation";
import type { WorkspaceProject } from "@/lib/projects/data";
import { emptyTaskFilters, filterTasks, taskAssigneeKey, type TaskFilters } from "@/lib/tasks/filters";
import { getOverviewTasks, filterOverviewTasks } from "@/lib/tasks/overview";
import { boardColumns, isAnsweredFor, isDueThisWeek, isTaskOverdue, taskProgress } from "@/lib/tasks/board";
import { changeTaskStatusAction } from "@/lib/tasks/actions";
import styles from "./tasks-board.module.css";
import details from "@/components/ui/details-dialog.module.css";
import controls from "@/components/ui/filter-bar.module.css";
import RichText from "@/components/rich-text/rich-text";
import ProgressBar from "@/components/ui/progress-bar";
import PageHeader from "@/components/page-header";
import { PersonButton } from "@/components/people/people-context";
import EmptyState from "@/components/ui/empty-state";
import { celebrate } from "@/components/ui/confetti";

const PROJECT_STORAGE_KEY = "flawment.tasks.project";
const ORDER_STORAGE_KEY = "flawment.tasks.projectOrder";
const MESSAGE_MS = 4000;

function readOrder(raw: string | null): number[] {
  try {
    const value: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(value) ? value.filter((item): item is number => typeof item === "number") : [];
  } catch {
    return [];
  }
}

function subscribeToStorage(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

type TaskStatus = ReturnType<typeof getOverviewTasks>[number]["status"];

/**
 * What the board shows, kept in the address so a refresh, Back and Forward, or a shared
 * link find it as it was. `project` null: none chosen yet, so the tab remembered on
 * this device is used; "" is All projects.
 */
type BoardState = { project: string | null; filters: TaskFilters; overdueOnly: boolean; weekOnly: boolean; mine: "" | "1" | "managed"; groupBy: "project" | "person" };
const BOARD_PARAMS = ["in", "q", "assignee", "stage", "priority", "overdue", "week", "mine", "group"] as const;

function readBoardState(search: URLSearchParams | ReadonlyURLSearchParams, projects: readonly { id: number }[]): BoardState {
  const linked = search.get("in");
  const mine = search.get("mine");
  const known = linked !== null && projects.some((project) => String(project.id) === linked);
  // A link that sets anything on the board (Overdue on the dashboard, say) means all projects
  // unless it names one: the tab remembered from last time could hide what the link is about.
  const anyParam = BOARD_PARAMS.some((key) => search.has(key));
  return {
    project: known ? linked : anyParam ? "" : null,
    filters: { ...emptyTaskFilters, query: search.get("q") ?? "", assignee: search.get("assignee") ?? "",
      stage: search.get("stage") ?? "", priority: search.get("priority") ?? "" },
    overdueOnly: search.get("overdue") === "1",
    weekOnly: search.get("week") === "1",
    mine: mine === "1" || mine === "managed" ? mine : "",
    groupBy: search.get("group") === "person" ? "person" : "project",
  };
}

function boardSearch(state: BoardState, projectId: string) {
  const params = new URLSearchParams(window.location.search);
  const values: Record<(typeof BOARD_PARAMS)[number], string> = {
    in: projectId, q: state.filters.query, assignee: state.filters.assignee, stage: state.filters.stage,
    priority: state.filters.priority, overdue: state.overdueOnly ? "1" : "", week: state.weekOnly ? "1" : "", mine: state.mine,
    group: state.groupBy === "person" ? "person" : "",
  };
  for (const key of BOARD_PARAMS) {
    if (values[key]) params.set(key, values[key]); else params.delete(key);
  }
  return params.toString();
}

export default function TasksOverview({ projects, currentUserId, today }: {
  projects: WorkspaceProject[]; currentUserId: number; today: string;
}) {
  const router = useRouter();
  // "" shows every project. The last choice is remembered on this device;
  // until the user picks one here, the remembered one (if it still exists) is used.
  const remembered = useSyncExternalStore(subscribeToStorage,
    () => localStorage.getItem(PROJECT_STORAGE_KEY), () => null);
  // A link can open the board on one project (?in=ID), e.g. "5 overdue tasks" on the Projects page.
  const search = useSearchParams();
  const [board, setBoard] = useState(() => readBoardState(search, projects));
  const [error, setError] = useState("");
  const { filters, overdueOnly, weekOnly, mine, groupBy, project: chosenProjectId } = board;
  // Tabs: A–Z by default; once the user drags them, their own order (new projects join A–Z at the end).
  const savedOrder = readOrder(useSyncExternalStore(subscribeToStorage,
    () => localStorage.getItem(ORDER_STORAGE_KEY), () => null));
  const position = (id: number) => { const index = savedOrder.indexOf(id); return index < 0 ? Infinity : index; };
  const sortedProjects = [...projects].sort((a, b) =>
    position(a.id) - position(b.id) || a.name.localeCompare(b.name));
  const alphabetical = [...projects].sort((a, b) => a.name.localeCompare(b.name)).map((project) => project.id);
  const sameAsAlphabetical = (ids: number[]) => ids.length === alphabetical.length && ids.every((id, index) => id === alphabetical[index]);
  // Only an order that really differs from A–Z counts as the user's own.
  const customOrder = !sameAsAlphabetical(sortedProjects.map((project) => project.id));
  // Projects you can add a task to (A–Z); the selected tab's project is picked first.
  const creatable = [...projects].filter((project) => project.canCreateTasks).sort((a, b) => a.name.localeCompare(b.name));
  const [draggingTab, setDraggingTab] = useState<number | null>(null);
  // While a tab is dragged, the others make room live; dropping saves this order, cancelling drops it.
  const [dragOrder, setDragOrder] = useState<number[] | null>(null);
  const orderedProjects = dragOrder
    ? dragOrder.flatMap((id) => sortedProjects.filter((project) => project.id === id))
    : sortedProjects;
  const projectId = chosenProjectId
    ?? (remembered && projects.some((project) => String(project.id) === remembered) ? remembered : "");
  // Groups the user opened or closed by hand; the rest follow their default.
  const [toggledGroups, setToggledGroups] = useState<Record<string, boolean>>({});
  // Addresses this board wrote itself that the router has not caught up with yet. Any other
  // new address is a navigation (the Tasks link in the sidebar, Back), and the board follows it.
  const written = useRef<string[]>([]);
  const searchString = search.toString();
  useEffect(() => {
    const index = written.current.indexOf(searchString);
    if (index >= 0) { written.current.splice(0, index + 1); return; }
    written.current = [];
    setBoard(readBoardState(new URLSearchParams(searchString), projects));
    setError("");
  // Only a new address resets the board, not new task data.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchString]);
  /** Changes what the board shows and writes it to the address (no server round trip). */
  function change(patch: Partial<BoardState>) {
    const next = { ...board, ...patch };
    setBoard(next);
    // An error about the last move no longer applies once the view changes.
    setError("");
    const query = boardSearch(next, next.project ?? projectId);
    written.current.push(query);
    window.history.replaceState(null, "", "?" + query);
  }
  const setFilters = (next: TaskFilters) => change({ filters: next });
  const setGroupBy = (value: BoardState["groupBy"]) => change({ groupBy: value });
  const [dragging, setDragging] = useState<number | null>(null);
  const [saving, setSaving] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  // A confirmation is a moment, not a state: it fades back to the task count after a few seconds.
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(""), MESSAGE_MS);
    return () => clearTimeout(timer);
  }, [message]);
  const [detailsId, setDetailsId] = useState<number | null>(null);
  // A new task: in one project's column (its "+ Create new"), or "choose" a project in the form (the header button).
  const [creatingIn, setCreatingIn] = useState<{ projectId: number; status: TaskStatus } | "choose" | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  // Statuses moved on the board but not yet confirmed by fresh server data.
  const [pending, setPending] = useState<Record<number, TaskStatus>>({});
  const [seenProjects, setSeenProjects] = useState(projects);
  const serverTasks = getOverviewTasks(projects);
  if (projects !== seenProjects) {
    // New server data: drop the moves it now confirms.
    setSeenProjects(projects);
    setPending((current) => Object.fromEntries(Object.entries(current).filter(([id, status]) =>
      serverTasks.find((task) => task.id === Number(id))?.status !== status)));
  }
  const allTasks = serverTasks.map((task) => task.id in pending ? { ...task, status: pending[task.id] } : task);
  const detailsTask = allTasks.find((task) => task.id === detailsId);
  const detailsProject = detailsTask && projects.find((project) => project.id === detailsTask.projectId);
  const detailsSource = detailsProject?.tasks.find((task) => task.id === detailsId);
  function openDetails(id: number) { setDetailsId(id); }
  function closeDetails() { setDetailsId(null); }
  const formatShortDeadline = (value: string) => value ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(value + "T00:00:00Z")) : "No deadline";
  type BoardTask = (typeof allTasks)[number];
  const managed = new Set(projects.filter((project) => project.canManageTasks).map((project) => project.id));
  const inScope = (task: { assignedTo: number | null; projectId: number }) =>
    !mine || (mine === "1" ? task.assignedTo === currentUserId : isAnsweredFor(task, currentUserId, managed));
  const tasks = filterOverviewTasks(allTasks, filters, projectId)
    .filter((task) => (!overdueOnly || isTaskOverdue(task, today)) && (!weekOnly || isDueThisWeek(task, today)) && inScope(task));
  const overdue = allTasks.filter((task) => isTaskOverdue(task, today) && (!projectId || String(task.projectId) === projectId));
  const assigneeNames = new Map(allTasks.map((task) => [taskAssigneeKey(task), task.assigneeName] as const));
  // The person filtered by stays a choice after their last task went to someone else,
  // or the filter would read "Everyone" while still hiding every task.
  if (filters.assignee && filters.assignee !== "unassigned" && !assigneeNames.has(filters.assignee)) {
    const member = projects.flatMap((project) => project.members).find((person) => String(person.id) === filters.assignee);
    assigneeNames.set(filters.assignee, member ? member.first_name + " " + member.last_name : "Selected person");
  }
  const assignees = Array.from(assigneeNames).filter(([key]) => key !== "unassigned").sort((a, b) => a[1].localeCompare(b[1]));
  // With one project picked there is nothing to group by project: it is one board.
  const singleProject = projectId !== "";
  const grouping = singleProject ? "project" : groupBy;
  const scopeTasks = singleProject ? allTasks.filter((task) => String(task.projectId) === projectId) : allTasks;
  const scopeProgress = taskProgress(scopeTasks);
  const selectedProject = projects.find((project) => String(project.id) === projectId);
  // The project a task can be added to when the board is empty: the one picked, if you may add tasks to it.
  const emptyAddTo = singleProject ? creatable.find((project) => String(project.id) === projectId) : undefined;
  const anyFilter = overdueOnly || weekOnly || mine !== "" || Object.values(filters).some(Boolean);
  const groups: (readonly [string, string])[] = Array.from(new Map(tasks.map((task) => grouping === "project"
    ? [String(task.projectId), task.projectName] as const
    : [taskAssigneeKey(task), task.assigneeName] as const)));
  // All projects, unfiltered: a project with no tasks yet still has its group, where its first task is added.
  if (grouping === "project" && !singleProject && !anyFilter && tasks.length > 0) {
    for (const project of [...projects].sort((a, b) => a.name.localeCompare(b.name)))
      if (project.tasks.length === 0 && project.canCreateTasks) groups.push([String(project.id), project.name]);
  }
  const groupKey = (task: BoardTask) => grouping === "project" ? String(task.projectId) : taskAssigneeKey(task);
  function saveOrder(ids: number[] | null) {
    animate(() => {
      if (ids && !sameAsAlphabetical(ids)) localStorage.setItem(ORDER_STORAGE_KEY, JSON.stringify(ids));
      else localStorage.removeItem(ORDER_STORAGE_KEY);
      // The storage event only reaches other tabs; tell this one too.
      window.dispatchEvent(new StorageEvent("storage", { key: ORDER_STORAGE_KEY }));
    });
  }
  function moveTab(id: number, toIndex: number) {
    const ids = sortedProjects.map((project) => project.id).filter((item) => item !== id);
    ids.splice(Math.max(0, Math.min(toIndex, ids.length)), 0, id);
    saveOrder(ids);
  }
  function selectProject(id: string) {
    change({ project: id, filters: { ...filters, stage: "" } });
    if (id) localStorage.setItem(PROJECT_STORAGE_KEY, id);
    else localStorage.removeItem(PROJECT_STORAGE_KEY);
  }
  function update(key: keyof TaskFilters, value: string) {
    setFilters({ ...filters, [key]: value });
  }
  /** Whether a task just created with this form would show on the board as it is filtered now. */
  function shownOnBoard(data: FormData) {
    const field = (name: string) => String(data.get(name) ?? "");
    const assignedTo = field("assigned_to") ? Number(field("assigned_to")) : null;
    const created = {
      title: field("title"), description: field("description"), status: field("status") || "TO_DO",
      priority: field("priority"), assignedTo, assigneeName: assignedTo === null ? "Unassigned" : "",
      stageId: field("stage_id") ? Number(field("stage_id")) : null, projectId: Number(field("project_id")),
      deadline: field("deadline"),
    };
    return (!projectId || String(created.projectId) === projectId) && filterTasks([created], filters).length > 0 &&
      (!overdueOnly || isTaskOverdue(created, today)) && (!weekOnly || isDueThisWeek(created, today)) &&
      inScope(created);
  }
  // The card gliding to its new place, the only one named for the view transition.
  const [gliding, setGliding] = useState<number | null>(null);
  // Let the browser glide a moved card from its old place to its new one.
  function animate(update: () => void, cardId?: number) {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // A view transition draws above everything, open dialogs included, so a card
    // moved from the task dialog would fly across it. Under a dialog, just update.
    const dialogOpen = document.querySelector("dialog[open]") !== null;
    if (!document.startViewTransition || reduceMotion || dialogOpen) { update(); return; }
    // Only the moved card takes part: naming every card made the browser snapshot the whole
    // board, which took seconds on boards with hundreds of cards.
    if (cardId !== undefined) flushSync(() => setGliding(cardId));
    const transition = document.startViewTransition(() => flushSync(update));
    if (cardId !== undefined) void transition.finished.finally(() => setGliding(null));
  }
  function undoMove(taskId: number) {
    animate(() => setPending((current) => {
      const rest = { ...current };
      delete rest[taskId];
      return rest;
    }), taskId);
  }
  async function move(task: BoardTask, status: TaskStatus, origin?: { x: number; y: number }) {
    if (saving !== null || status === task.status || !task.canChangeStatus) return;
    const expected = serverTasks.find((item) => item.id === task.id)?.status ?? task.status;
    setError(""); setMessage("");
    // Move the card right away; the server confirms it in the background.
    animate(() => {
      setPending((current) => ({ ...current, [task.id]: status }));
      setSaving(task.id); setDragging(null); setDropTarget(null);
    }, task.id);
    try {
      const data = new FormData();
      data.set("project_id", String(task.projectId));
      data.set("task_id", String(task.id));
      data.set("status", status);
      data.set("expected_status", expected);
      const result = await changeTaskStatusAction(data);
      if (result.error) { setError(result.error); undoMove(task.id); }
      else {
        setMessage('Status saved for "' + task.title + '".');
        if (status === "COMPLETED") {
          // Finishing the last open task of a project, or your own last one, earns the big burst.
          const stillOpen = (other: BoardTask) => other.id !== task.id && other.status !== "COMPLETED" && other.status !== "CANCELLED";
          const projectCleared = !allTasks.some((other) => other.projectId === task.projectId && stillOpen(other));
          const mineCleared = task.assignedTo === currentUserId && !allTasks.some((other) => other.assignedTo === currentUserId && stillOpen(other));
          celebrate(projectCleared || mineCleared ? "big" : "small", origin);
        }
      }
      router.refresh();
    } catch {
      setError("Could not move the task. Please try again.");
      undoMove(task.id);
    } finally {
      setSaving(null);
    }
  }
  const createForm = creatingIn !== null && <TaskDetailsForm
    project={creatable.find((p) => creatingIn === "choose" ? String(p.id) === projectId : p.id === creatingIn.projectId) ?? creatable[0]}
    initialStatus={creatingIn === "choose" ? undefined : creatingIn.status}
    projectChoices={creatingIn === "choose" ? creatable : undefined} showOpenProject={false} onClose={() => setCreatingIn(null)}
    onSaved={(data) => {
      setMessage(shownOnBoard(data) ? "Task added." : "Task added. Your filters hide it: clear them to see it.");
      setCreatingIn(null); router.refresh();
    }} />;
  // No tasks anywhere: search and filters would have nothing to work on, so only the way to start is shown.
  if (allTasks.length === 0) return <div className={styles.page}>
    <PageHeader title="Tasks" />
    {creatable.length > 0
      ? <EmptyState art="tasks" title="No tasks yet"
        action={<button className="primary-button" onClick={() => setCreatingIn("choose")}><span aria-hidden="true">+</span> Create your first task</button>}>
        Add a task, give it to someone and follow it across the board.</EmptyState>
      : <EmptyState art="tasks" title="No tasks yet" action={<Link className="primary-button" href="/?view=projects">Go to projects</Link>}>
        {projects.length > 0 ? "Tasks from your projects will show up here." : "Tasks belong to projects. Once you have a project, its tasks will show up here."}</EmptyState>}
    {createForm}
  </div>;
  return <div className={styles.page}>
    {/* Each project's columns also add tasks straight into it; here a project is picked in the form. */}
    <PageHeader title="Tasks" actions={creatable.length > 0 &&
      <button className="primary-button" onClick={() => setCreatingIn("choose")}><span aria-hidden="true">+</span> New task</button>} />
    {projects.length > 1 && <div className={styles.projectTabs} role="group" aria-label="Show tasks from"
      onDragOver={(event) => { if (draggingTab !== null) event.preventDefault(); }}
      onDrop={(event) => {
        // Anywhere on the row counts, gaps included.
        event.preventDefault();
        if (dragOrder) saveOrder(dragOrder);
        setDraggingTab(null); setDragOrder(null);
      }}>
      <button type="button" aria-pressed={projectId === ""} onClick={() => selectProject("")}>
        <span className={styles.tabName}>All projects</span><span className={styles.tabCount}>{allTasks.length}</span>
      </button>
      {orderedProjects.map((project, index) => <button key={project.id} type="button"
        aria-pressed={projectId === String(project.id)} title={project.name + " · drag or Alt+←/→ to reorder"}
        className={draggingTab === project.id ? styles.tabDragging : undefined}
        style={{ viewTransitionName: "project-tab-" + project.id }}
        draggable
        onClick={() => selectProject(String(project.id))}
        onKeyDown={(event) => {
          if (!event.altKey || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
          event.preventDefault();
          moveTab(project.id, index + (event.key === "ArrowLeft" ? -1 : 1));
        }}
        onDragStart={(event) => {
          event.dataTransfer.setData("text/plain", project.name);
          event.dataTransfer.effectAllowed = "move";
          setDraggingTab(project.id); setDragOrder(sortedProjects.map((item) => item.id));
        }}
        onDragEnter={() => {
          if (draggingTab === null || draggingTab === project.id || !dragOrder) return;
          const ids = dragOrder.filter((id) => id !== draggingTab);
          ids.splice(index, 0, draggingTab);
          setDragOrder(ids);
        }}
        onDragEnd={() => { setDraggingTab(null); setDragOrder(null); }}>
        <span className={styles.tabName}>{project.name}</span><span className={styles.tabCount}>{project.tasks.length}</span>
      </button>)}
      {customOrder && <button type="button" className={styles.resetOrder} onClick={() => saveOrder(null)}>Reset to A–Z</button>}
    </div>}
    {/* One quiet line instead of a block of tiles: the Overdue filter shows them. */}
    {overdue.length > 0 && !overdueOnly && <p className={styles.overdueNote}>
      <span className={styles.overdueDot} aria-hidden="true" />
      <strong>{overdue.length} overdue {overdue.length === 1 ? "task" : "tasks"}</strong>
      <button type="button" className={styles.showMore} onClick={() => {
        change({ overdueOnly: true, weekOnly: false, mine: "", filters: { ...emptyTaskFilters } });
      }}>Show them</button>
    </p>}
    <div className={controls.toolbar} role="group" aria-label="Task filters">
      <div className={controls.toolbarRow}>
        <input className={controls.search} type="search" aria-label="Search tasks" placeholder="Search tasks by title or description"
          value={filters.query} onChange={(e) => update("query", e.target.value)} />
        {!singleProject && <div className={styles.toggle} role="group" aria-label="Group tasks">
          <button aria-pressed={groupBy === "project"} onClick={() => setGroupBy("project")}>By project</button>
          <button aria-pressed={groupBy === "person"} onClick={() => setGroupBy("person")}>By person</button>
        </div>}
      </div>
      <div className={controls.toolbarRow}>
        {/* The first option names each filter, so the pills need no labels above them. */}
        <select className={controls.filter} aria-label="Assignee" data-active={filters.assignee !== ""} value={filters.assignee}
          onChange={(e) => update("assignee", e.target.value)}>
          <option value="">Everyone</option><option value="unassigned">Unassigned</option>
          {assignees.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select>
        <select className={controls.filter} aria-label="Stage" data-active={filters.stage !== ""} value={filters.stage}
          onChange={(e) => update("stage", e.target.value)}>
          <option value="">All stages</option><option value="none">No stage</option>
          {projects.filter((project) => !projectId || String(project.id) === projectId).flatMap((project) =>
            project.stages.map((stage) => <option key={stage.id} value={stage.id}>{singleProject ? stage.name : project.name + " · " + stage.name}</option>))}
        </select>
        <select className={controls.filter} aria-label="Priority" data-active={filters.priority !== ""} value={filters.priority}
          onChange={(e) => update("priority", e.target.value)}>
          <option value="">Any priority</option>
          {["LOW", "MEDIUM", "HIGH", "URGENT"].map((value) => <option key={value} value={value}>{value.charAt(0) + value.slice(1).toLowerCase()}</option>)}
        </select>
        <label className={controls.chip}><input type="checkbox" checked={overdueOnly} onChange={(e) => change({ overdueOnly: e.target.checked })} />Overdue</label>
        <label className={controls.chip}><input type="checkbox" checked={weekOnly} onChange={(e) => change({ weekOnly: e.target.checked })} />Due this week</label>
        <label className={controls.chip}><input type="checkbox" checked={mine === "1"} onChange={(e) => change({ mine: e.target.checked ? "1" : "" })} />Only my tasks</label>
        {/* Only where it differs from everyone's tasks and from your own. */}
        {(mine === "managed" || (managed.size > 0 && managed.size < projects.length)) &&
          <label className={controls.chip}><input type="checkbox" checked={mine === "managed"}
            onChange={(e) => change({ mine: e.target.checked ? "managed" : "" })} />Mine and projects I manage</label>}
      </div>
    </div>
    <div className={controls.statusRow}>
      <div className={controls.statusText}>
        <p className={controls.status} role="status" aria-live="polite">{saving !== null ? "Saving task status…" : message || "Showing " + tasks.length + " of " + scopeTasks.length + " tasks"}</p>
        {anyFilter && <button className={controls.clear} type="button"
          onClick={() => change({ filters: { ...emptyTaskFilters }, overdueOnly: false, weekOnly: false, mine: "" })}>
          Clear filters
        </button>}
      </div>
      {/* One project: its progress sits here, always visible, so the board starts at the same place even when nothing matches. */}
      {singleProject && <ProgressBar label={selectedProject?.name ?? "Project"} percent={scopeProgress.percent} caption={scopeProgress.done + "/" + scopeProgress.total + " done"} />}
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {tasks.length === 0
        // Nothing matches: keep the board's shape, with every status column empty.
        ? <section className={styles.group} aria-label="No tasks match your filters">
          <div className={styles.columns}>
            {boardColumns.filter((column) => column.status !== "CANCELLED").map((column) =>
              <section key={column.status} className={styles.column} aria-label={column.label}>
                <h3>{column.label} · 0</h3>
                <p className={styles.dropHint}>No tasks</p>
                {/* One project picked: you can still add a task to it here, filters or not. */}
                {emptyAddTo && <button type="button" className={styles.addTask} aria-label={"Create new task in " + column.label}
                  onClick={() => setCreatingIn({ projectId: emptyAddTo.id, status: column.status })}>
                  <span aria-hidden="true">+</span> Create new</button>}
              </section>)}
          </div>
        </section>
      : groups.map(([key, name]) => {
        const groupTasks = tasks.filter((task) => groupKey(task) === key);
        const progress = taskProgress(allTasks.filter((task) => groupKey(task) === key));
        // Finished groups start folded away; a single group is always open.
        const collapsible = groups.length > 1;
        // An empty project starts folded too: its group is there for adding its first task.
        const collapsed = collapsible && (toggledGroups[key] ?? (progress.complete || groupTasks.length === 0));
        const boardId = "board-" + grouping + "-" + key;
        // Grouped by project: "+ Create new" at the foot of each column, straight into this project and status.
        const addTo = grouping === "project" ? creatable.find((project) => String(project.id) === key) : undefined;
        return <section key={key} className={styles.group} aria-label={name}>
          {!singleProject && <div className={styles.groupHeading}>
            {collapsible ? <h2><button type="button" className={styles.groupToggle} aria-expanded={!collapsed} aria-controls={boardId}
              onClick={() => setToggledGroups((current) => ({ ...current, [key]: !collapsed }))}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
              {name}<span className={styles.groupCount}>{groupTasks.length}</span>
            </button></h2> : <h2>{name}</h2>}
            <ProgressBar label={name} percent={progress.percent} caption={progress.done + "/" + progress.total + " done"} />
          </div>}
          {!collapsed && <div className={styles.columns} id={boardId}>
            {boardColumns.filter((column) => column.status !== "CANCELLED" || groupTasks.some((task) => task.status === "CANCELLED")).map((column) => {
              const cards = groupTasks.filter((task) => task.status === column.status);
              const target = key + ":" + column.status;
              return <section key={column.status}
                className={styles.column + (dropTarget === target ? " " + styles.dropTarget : "")}
                aria-label={name + ": " + column.label}
                onDragOver={(event) => {
                  if (dragging === null || saving !== null) return;
                  event.preventDefault();
                  if (dropTarget !== target) setDropTarget(target);
                }}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTarget(null);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  const task = allTasks.find((item) => item.id === dragging);
                  setDragging(null); setDropTarget(null);
                  // The confetti for a finished task bursts from where the card was dropped.
                  if (task && groupKey(task) === key) void move(task, column.status, { x: event.clientX, y: event.clientY });
                  else if (task) setError("Move tasks between status columns within the same group.");
                }}>
                <h3>{column.label} · {cards.length}</h3>
                {cards.map((task) => <article key={task.id}
                  className={styles.card + (dragging === task.id ? " " + styles.dragging : "")}
                  style={gliding === task.id ? { viewTransitionName: "task-card-" + task.id, viewTransitionClass: "task-card" } : undefined}
                  draggable={task.canChangeStatus && saving === null}
                  aria-busy={saving === task.id}
                  role="button" tabIndex={0}
                  // No aria-label: the card's own text (priority, title, assignee, deadline, overdue) is its name.
                  onClick={() => openDetails(task.id)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault(); openDetails(task.id);
                    }
                  }}
                  onDragStart={(event) => {
                    if (!task.canChangeStatus || saving !== null) { event.preventDefault(); return; }
                    event.dataTransfer.setData("text/plain", String(task.id));
                    event.dataTransfer.effectAllowed = "move"; setDragging(task.id); setError("");
                  }}
                  onDragEnd={() => { setDragging(null); setDropTarget(null); }}>
                  <h4><span className={styles.priority} data-priority={task.priority} title={taskPriorityLabels[task.priority] + " priority"} />
                    <span className="visually-hidden">{taskPriorityLabels[task.priority]} priority: </span>{task.title}</h4>
                  <div className={styles.cardMeta}>
                    <span title={task.assigneeName}>{task.assigneeName}</span>
                    <span className={isTaskOverdue(task, today) ? styles.lateText : undefined}>{formatShortDeadline(task.deadline)}{isTaskOverdue(task, today) && <span className="visually-hidden"> (overdue)</span>}</span>
                  </div>
                </article>)}
                {cards.length === 0 && <p className={styles.dropHint}>No tasks</p>}
                {addTo && column.status !== "CANCELLED" && <button type="button" className={styles.addTask}
                  aria-label={"Create new task in " + column.label}
                  onClick={() => setCreatingIn({ projectId: addTo.id, status: column.status })}>
                  <span aria-hidden="true">+</span> Create new</button>}
              </section>;
            })}
          </div>}
        </section>;
      })}
    {createForm}
    {detailsTask && (detailsProject && detailsSource?.canEdit
      // Whoever may edit the task (its coordinators, or the contributor who added it) edits it right here.
      ? <TaskDetailsForm key={detailsSource.id} project={detailsProject} task={detailsSource}
        overdue={isTaskOverdue(detailsTask, today)} onClose={closeDetails}
        onSaved={() => { setMessage('Saved "' + detailsSource.title + '".'); closeDetails(); router.refresh(); }} />
      : <TaskDetailsDialog title={detailsTask.title} onClose={closeDetails}>
        <p className={details.detailsContext}><Link href={"/?project=" + detailsTask.projectId}>{detailsTask.projectName}</Link> · {detailsTask.stageName}</p>
        <TaskDialogColumns side={<dl className={details.detailsFacts}>
          <div><dt>Status</dt><dd>{detailsTask.canChangeStatus
            ? <select className={details.detailsStatus} aria-label={"Status for " + detailsTask.title} value={detailsTask.status}
              disabled={saving !== null} onChange={(event) => {
                const box = event.currentTarget.getBoundingClientRect();
                void move(detailsTask, event.target.value as TaskStatus, { x: box.left + box.width / 2, y: box.top });
              }}>
              {boardColumns.map((option) => <option key={option.status} value={option.status}>{taskStatusLabels[option.status]}</option>)}
            </select>
            : taskStatusLabels[detailsTask.status]}</dd></div>
          <div><dt>Priority</dt><dd><span className={styles.badge} data-priority={detailsTask.priority}>{taskPriorityLabels[detailsTask.priority]}</span></dd></div>
          <div><dt>Assigned to</dt><dd><PersonButton id={detailsTask.assignedTo} name={detailsTask.assigneeName}><strong>{detailsTask.assigneeName}</strong></PersonButton></dd></div>
          <div><dt>Deadline</dt><dd className={isTaskOverdue(detailsTask, today) ? styles.lateText : undefined}>
            {formatTaskDeadline(detailsTask.deadline)}{isTaskOverdue(detailsTask, today) ? " · overdue" : ""}
          </dd></div>
        </dl>}>
          {detailsTask.description ? <RichText text={detailsTask.description} /> : <p className={details.detailsEmpty}>No description yet.</p>}
        </TaskDialogColumns>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <Link className={"secondary-button " + details.detailsOpen} href={"/?task=" + detailsTask.id}>Open task page</Link>
        </div>
      </TaskDetailsDialog>)}
  </div>;
}
