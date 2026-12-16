import { z } from "zod";
import { getDocumentProjects } from "@/lib/documents/data";
import { buildVariables } from "@/lib/documents/engine";
import { projectInsights } from "@/lib/documents/insights";
import { projectHistory } from "@/lib/documents/pace";
import { stageRows } from "@/lib/documents/stages";
import { workspaceToday } from "@/lib/time-off/dates";
import { defineTool } from "./define";
import { recordId } from "./inputs";

export const getProjectHealth = defineTool({
  name: "get_project_health",
  description: "How a project is really doing, worked out by the app: schedule health, progress against time passed, task counts, a forecast of when it finishes at the recent pace, each stage, and what needs attention, most serious first (overdue or unstarted urgent work, deadlines during someone's time off, unowned tasks, tasks due after the end). Use it for risks, \"will we make it\", blockers and status questions about one project.",
  status: "Taking the project's pulse…",
  input: z.object({ project_id: recordId }),
  async run({ project_id }, { actor }) {
    if (!actor) return { ok: false, error: "Sign in first." };
    const [project] = await getDocumentProjects(actor, project_id);
    if (!project) return { ok: false, error: "Project unavailable." };
    const today = workspaceToday();
    const facts = buildVariables(project, today);
    const { forecast, open } = projectHistory(project, today);
    const insights = projectInsights(project, today);
    const count = (status: string) => project.tasks.filter((task) => task.status === status).length;
    return { ok: true, value: {
      project: { id: project.id, name: project.name, start_date: project.startDate, end_date: project.endDate },
      schedule_health: facts.scheduleHealth, tasks_done: facts.progress, time_passed: facts.timeElapsed, time_left: facts.daysRemaining,
      tasks: {
        total: project.tasks.length, open, overdue_among_open: Number(facts.overdueTasks), unassigned: Number(facts.unassignedTasks),
        to_do: count("TO_DO"), in_progress: count("IN_PROGRESS"), in_review: count("IN_REVIEW"), completed: count("COMPLETED"), cancelled: count("CANCELLED"),
      },
      forecast: forecast.state === "expected" ? {
        finishes_around: forecast.day,
        compared_with_end_date: !project.endDate ? "no end date" : forecast.day <= project.endDate ? "in time" : "late",
        based_on: `${forecast.completed} tasks completed in the last ${forecast.days} days`,
      } : forecast.state === "finished" ? "All tasks are done." : "Too little recent work to forecast.",
      stages: stageRows(project, today).map(({ stage, tasks, done, label }) => ({
        id: stage?.id ?? null, name: stage?.name ?? "Outside any stage", deadline: stage?.deadline ?? null, done, tasks: tasks.length, state: label,
      })),
      needs_attention: insights.slice(0, 12).map(({ tone, subject, text }) => ({ severity: tone, what: `${subject} ${text}` })),
      more_to_attend: Math.max(insights.length - 12, 0),
      // The tasks named above with ids, so they can be linked or changed without another lookup.
      open_tasks: project.tasks.filter((task) => task.status !== "COMPLETED" && task.status !== "CANCELLED")
        .sort((a, b) => (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999")).slice(0, 30)
        .map(({ id, title, deadline, assignee }) => ({ id, title, link: `[${title}](/?task=${id})`, deadline, assignee: assignee?.name ?? null })),
    } };
  },
});
