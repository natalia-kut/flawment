import test from "node:test";
import assert from "node:assert/strict";
import { builtInTemplates } from "../lib/documents/built-in-templates";
import { documentMarkdown } from "../lib/documents/markdown";
import { chartKindOptions, type DocumentTemplate } from "../lib/documents/template-schema";
import type { DocumentProject, DocumentTask } from "../lib/documents/types";

const today = "2026-11-25";
const anna = { id: 1, name: "Anna Nowak", email: "anna@example.test", username: "anna" };

function project(tasks: Partial<DocumentTask>[]): DocumentProject {
  return {
    id: 1, name: "Portal", description: "Orders online.", status: "IN_PROGRESS", startDate: "2026-11-01", endDate: "2027-01-31", owner: anna,
    stages: [{ id: 1, name: "Build", deadline: "2026-12-01" }],
    members: [{ person: anna, role: "OWNER", joinedAt: "2026-11-01", absences: [] }],
    tasks: tasks.map((task, index) => ({
      id: index + 1, title: `Task ${index + 1}`, description: null, status: "TO_DO", priority: "MEDIUM",
      deadline: "2026-12-10", assignee: anna, creator: anna, stage: null,
      createdOn: "2026-11-20", completedOn: null, commentDays: [], files: [], ...task,
    })),
  };
}

const sample = project([
  { title: "Front | Back", deadline: "2026-11-20", priority: "HIGH" },
  { status: "COMPLETED", completedOn: "2026-11-24", deadline: "2026-11-24" },
  { assignee: null, stage: { id: 1, name: "Build", deadline: "2026-12-01" } },
]);

test("every built-in template becomes Markdown with the project's figures", () => {
  for (const template of builtInTemplates) {
    const text = documentMarkdown(template, sample, today);
    assert.ok(text.startsWith("# Portal"), template.id);
    assert.match(text, /Owner: Anna Nowak/, template.id);
    assert.equal(text.includes("{{"), false, `${template.id} left a variable unfilled`);
  }
});

test("a task title with a pipe stays in its table cell", () => {
  const template: DocumentTemplate = {
    id: "t", name: "Tasks", description: "", isBuiltIn: false, projectId: null, showStatus: false, showName: false,
    blocks: [{
      id: "b", type: "taskTable", title: "Open work", columns: ["title", "assignee", "timing"],
      filter: { statuses: [], priorities: [], due: "any", assignment: "any" }, sort: "deadline", limit: null, emptyText: "",
    }],
  };
  const rows = documentMarkdown(template, sample, today).split("\n").filter((line) => line.startsWith("| ") && line.includes("Front"));
  assert.deepEqual(rows, ["| Front \\| Back | Anna Nowak | 5 days late |"]);
});

test("every chart is told in words", () => {
  for (const { key } of chartKindOptions) {
    const template: DocumentTemplate = {
      id: "t", name: "Chart", description: "", isBuiltIn: false, projectId: null, showStatus: false, showName: false,
      blocks: [{ id: "c", type: "chart", kind: key, title: "Chart" }],
    };
    const body = documentMarkdown(template, sample, today).split("### Chart\n\n")[1]?.trim();
    assert.ok(body, `${key} says nothing`);
  }
});
