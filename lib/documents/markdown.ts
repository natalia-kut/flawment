import { projectActivity, projectFiles } from "./activity";
import {
  addDays, buildVariables, countByStatus, describeTiming, formatDay, interpolate, isOpen, plural, projectPace, roleLabel, selectMembers, selectTasks,
  type MemberRow,
} from "./engine";
import { projectInsights } from "./insights";
import { projectHistory } from "./pace";
import { stageRows } from "./stages";
import { teamPlan } from "./team-plan";
import {
  memberColumnOptions, taskColumnOptions, variableOptions,
  type ChartKind, type DocumentTemplate, type MemberColumn, type TaskColumn, type TemplateBlock,
} from "./template-schema";
import { taskPriorityLabels, taskStatusLabels, taskStatuses, type DocumentProject, type DocumentTask } from "./types";

/**
 * A document as Markdown, for MCP clients and anywhere else without the page:
 * the same blocks and figures as the Documents page (the same engine), with
 * each chart told in a few lines instead of drawn.
 */

const variableLabels = Object.fromEntries(variableOptions.map((option) => [option.key, option.label]));
const taskColumnLabels = Object.fromEntries(taskColumnOptions.map((option) => [option.key, option.label]));
const memberColumnLabels = Object.fromEntries(memberColumnOptions.map((option) => [option.key, option.label]));

// A title with "|" or a line break would otherwise split the table row.
const cell = (value: string | number) => String(value).replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ");

function table(headers: string[], rows: (string | number)[][]) {
  return [
    `| ${headers.map(cell).join(" | ")} |`,
    `| ${headers.map(() => "---").join(" | ")} |`,
    ...rows.map((row) => `| ${row.map(cell).join(" | ")} |`),
  ].join("\n");
}

function taskCell(column: TaskColumn, task: DocumentTask, today: string): string {
  switch (column) {
    case "title": return task.title;
    case "assignee": return task.assignee?.name ?? "Unassigned";
    case "status": return taskStatusLabels[task.status];
    case "stage": return task.stage?.name ?? "No stage";
    case "priority": return taskPriorityLabels[task.priority];
    case "deadline": return formatDay(task.deadline);
    case "timing": return describeTiming(task, today);
    case "completed": return task.completedOn ? formatDay(task.completedOn) : "—";
    case "creator": return task.creator.name;
    case "description": return task.description ?? "—";
  }
}

function memberCell(column: MemberColumn, row: MemberRow, project: DocumentProject): string | number {
  switch (column) {
    case "name": return row.person.name;
    case "email": return row.person.email;
    case "role": return roleLabel(project, row);
    case "joined": return formatDay(row.joinedAt);
    case "open": return row.open;
    case "completed": return row.completed;
    case "overdue": return row.overdue;
    case "highPriority": return row.highPriority;
  }
}

/** Monday of the week a day falls in. */
function weekOf(day: string) {
  return addDays(day, -((new Date(day).getUTCDay() + 6) % 7));
}

function chart(kind: ChartKind, project: DocumentProject, today: string): string {
  switch (kind) {
    case "status": {
      const counts = countByStatus(project);
      return taskStatuses.filter((status) => counts[status] > 0).map((status) => `${taskStatusLabels[status]} ${counts[status]}`).join(" · ") || "No tasks yet.";
    }
    case "pace": {
      const { progress, elapsed } = projectPace(project, today);
      const { forecast } = projectHistory(project, today);
      const outlook = forecast.state === "finished" ? "All work is done."
        : forecast.state === "expected" ? `At the recent pace, the open work is done by ${formatDay(forecast.day)}.`
        : "Too little work is done yet to forecast when it ends.";
      return `${progress}% of the tasks are done${elapsed === null ? "" : `, ${elapsed}% of the planned time has passed`}. ${outlook}`;
    }
    case "stageRoadmap": {
      const rows = stageRows(project, today);
      if (rows.length === 0) return "No stages yet.";
      return rows.map((row) => `- **${row.stage?.name ?? "Outside any stage"}**: ${row.done}/${row.tasks.length} done · ${row.label}`).join("\n");
    }
    case "teamPlan": {
      const { rows, conflicts } = teamPlan(project, today);
      const lines = rows.map((row) => {
        const due = [...row.due.values()].flat().length;
        const away = row.absences.length ? ` · away ${row.absences.map((absence) => formatDay(absence.start) + (absence.end !== absence.start ? `–${formatDay(absence.end)}` : "")).join(", ")}` : "";
        return `- **${row.name}**: ${plural(row.late.length, "late task")}, ${due} due in the next two weeks${away}`;
      });
      const clashes = conflicts.map((conflict) => `- ${conflict.task.title} is due ${formatDay(conflict.task.deadline)}, while ${conflict.name} is away`);
      return [...lines, ...(clashes.length ? ["", "Due while away:", ...clashes] : [])].join("\n") || "No open work in the next two weeks.";
    }
    case "timeline":
    case "deadlineWeeks": {
      const weeks = new Map<string, DocumentTask[]>();
      for (const task of project.tasks.filter((task) => isOpen(task) && task.deadline)) {
        const week = weekOf(task.deadline!);
        weeks.set(week, [...weeks.get(week) ?? [], task]);
      }
      if (weeks.size === 0) return "No open tasks with a deadline.";
      return [...weeks.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([week, tasks]) =>
        `- Week of ${formatDay(week)}${week < weekOf(today) ? " (past)" : ""}: ${tasks.map((task) => task.title).join(", ")}`).join("\n");
    }
  }
}

function section(title: string, variables: Record<string, string>, body: string) {
  const heading = title.trim() ? `### ${interpolate(title, variables)}\n\n` : "";
  return heading + body;
}

function block(item: TemplateBlock, project: DocumentProject, today: string, variables: Record<string, string>): string {
  switch (item.type) {
    case "heading": return `## ${interpolate(item.text, variables)}`;
    case "text": return interpolate(item.text, variables).split(/\n+/).filter((line) => line.trim()).join("\n\n");
    case "facts": return section(item.title, variables, table(["Fact", "Value"], item.facts.map((key) => [variableLabels[key], variables[key] || "—"])));
    case "metrics": return item.metrics.map((key) => `- **${variables[key]}** ${variableLabels[key]}`).join("\n");
    case "insights": {
      const notes = projectInsights(project, today);
      return section(item.title, variables, notes.length ? notes.map((note) => `- **${note.subject}** ${note.text}`).join("\n") : "Nothing needs attention right now.");
    }
    case "activity": {
      const { completed, added, discussed, files } = projectActivity(project, today, item.days);
      const group = (title: string, lines: string[]) => lines.length ? [`**${title}** (${lines.length})`, ...lines.map((line) => `- ${line}`)].join("\n") : "";
      const body = [
        group("Completed", completed.map((task) => [task.title, task.assignee?.name, formatDay(task.completedOn)].filter(Boolean).join(" · "))),
        group("Added", added.map((task) => `${task.title} · ${task.assignee?.name ?? "Unassigned"} · ${task.deadline ? "due " + formatDay(task.deadline) : "no deadline"}`)),
        group("Discussed", discussed.map(({ task, comments }) => `${task.title} · ${plural(comments, "comment")}`)),
        group("New files", files.map((file) => `${file.name} · ${file.task.title} · ${formatDay(file.addedOn)}`)),
      ].filter(Boolean).join("\n\n");
      return section(item.title, variables, body || `Nothing happened in the last ${plural(item.days, "day")}.`);
    }
    case "fileTable": {
      const files = projectFiles(project);
      return section(item.title, variables, files.length
        ? table(["File", "Task", "Added"], files.map((file) => [file.name, file.task.title, formatDay(file.addedOn)]))
        : "No files are attached to this project's tasks.");
    }
    case "chart": return section(item.title, variables, chart(item.kind, project, today));
    case "taskTable": {
      const tasks = selectTasks(project, today, item.filter, item.sort, item.limit);
      return section(item.title, variables, tasks.length
        ? table(item.columns.map((column) => taskColumnLabels[column]), tasks.map((task) => item.columns.map((column) => taskCell(column, task, today))))
        : item.emptyText || "No tasks match this section.");
    }
    case "memberTable": {
      const rows = selectMembers(project, today, item.sort);
      return section(item.title, variables, rows.length
        ? table(item.columns.map((column) => memberColumnLabels[column]), rows.map((row) => item.columns.map((column) => memberCell(column, row, project))))
        : "This project has no members yet.");
    }
    // Signatures belong on paper: a text copy has nothing to sign.
    case "signatures": return "";
    case "pageBreak": return "---";
  }
}

export function documentMarkdown(template: DocumentTemplate, project: DocumentProject, today: string) {
  const variables = buildVariables(project, today);
  const header = [
    `# ${project.name}${template.showName ? ` · ${template.name}` : ""}`,
    project.description,
    [
      template.showStatus ? `**${variables.scheduleHealth}**` : null,
      `Owner: ${project.owner.name}`,
      `Period: ${formatDay(project.startDate)} – ${formatDay(project.endDate)}`,
      `Team: ${variables.memberCount}`,
      `Generated: ${formatDay(today)}`,
    ].filter(Boolean).join(" · "),
  ].filter(Boolean).join("\n\n");
  const body = template.blocks.map((item) => block(item, project, today, variables)).filter(Boolean);
  return [header, ...body].join("\n\n") + "\n";
}
