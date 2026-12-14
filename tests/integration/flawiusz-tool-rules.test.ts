import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { saveTemplateFor } from "../../lib/documents/service";
import { templateGoneMessage } from "../../lib/documents/template-schema";
import { runTool, type ToolResult } from "../../lib/flawiusz/tools/tool-list";
import { prisma } from "../../lib/prisma";

const errorOf = (result: ToolResult) => (result.ok ? null : result.error);

test("Flawiusz's tools keep the app's rules for templates, comments, statuses and dates", async () => {
  const name = `flawiusz-rules-${randomUUID().slice(0, 8)}`;
  const users: number[] = [];
  try {
    for (const suffix of ["owner", "helper", "outsider"]) {
      const user = await prisma.user.create({ data: {
        username: `${name}-${suffix}`, email: `${name}-${suffix}@example.test`, first_name: suffix, last_name: "Rules", password: "unused",
      } });
      users.push(user.id);
    }
    const [ownerId, helperId, outsiderId] = users;
    const owner = { id: ownerId, role: "USER" } as const;
    const helper = { id: helperId, role: "USER" } as const;
    const outsider = { id: outsiderId, role: "USER" } as const;
    const invoke = (actor: typeof owner, tool: string, args: unknown, chosenProjectId?: number | null) =>
      runTool(tool, args, { actor, chosenProjectId });

    const project = await prisma.project.create({ data: {
      name, start_date: new Date("2026-01-01"), owner_id: ownerId,
      memberships: { create: [{ user_id: ownerId, role: "OWNER" }, { user_id: helperId, role: "CONTRIBUTOR" }] },
      tasks: { create: [
        // Around the end of summer time in Warsaw (2026-10-25 01:00 UTC).
        { title: "Late on the 24th", created_by: ownerId, assigned_to: ownerId, created_at: new Date("2026-10-24T21:30:00Z") },
        { title: "Early on the 25th", created_by: ownerId, assigned_to: ownerId, created_at: new Date("2026-10-24T22:30:00Z") },
        { title: "Late on the 25th", created_by: ownerId, assigned_to: ownerId, created_at: new Date("2026-10-25T22:30:00Z") },
        { title: "Early on the 26th", created_by: ownerId, assigned_to: ownerId, created_at: new Date("2026-10-25T23:30:00Z") },
      ] },
    }, include: { tasks: { orderBy: { id: "asc" } } } });
    const [ownersTask, otherTask] = project.tasks;
    const blocks = [{ type: "text", text: "Status: {{scheduleHealth}}." }];

    // Templates: a new one needs a project, which must be the user's own to see.
    assert.match(errorOf(await invoke(owner, "propose_template", { name: `${name} a`, blocks }))!, /project_id is missing/);
    assert.ok((await invoke(owner, "propose_template", { name: `${name} a`, blocks }, project.id)).ok);
    assert.match(errorOf(await invoke(outsider, "propose_template", { name: `${name} a`, project_id: project.id, blocks }))!, /There is no project/);
    const saved = await invoke(owner, "save_template", { name: `${name} saved`, project_id: project.id, blocks });
    assert.ok(saved.ok);
    const templateId = (saved.value as { id: string }).id;
    assert.match(errorOf(await invoke(outsider, "propose_template", { template_id: templateId, name: "Mine now", blocks }))!, /no custom template/);
    assert.match(errorOf(await invoke(outsider, "save_template", { template_id: templateId, name: "Mine now", blocks }))!, /no custom template/);
    assert.equal((await prisma.documentTemplate.findFirstOrThrow({ where: { name: `${name} saved` } })).owner_id, ownerId);

    // Saving changes to a template deleted meanwhile says so, instead of "try again" forever.
    await prisma.documentTemplate.deleteMany({ where: { name: `${name} saved` } });
    const gone = await saveTemplateFor(owner, templateId, { name: `${name} saved`, description: "", blocks, showStatus: true, showName: true });
    assert.deepEqual(gone, { ok: false, error: templateGoneMessage });

    // A reply only to a comment on the same task.
    const comment = await invoke(owner, "add_comment", { task_id: otherTask.id, body: "Elsewhere" });
    assert.ok(comment.ok);
    const parentId = (comment.value as { id: number }).id;
    assert.match(errorOf(await invoke(owner, "add_comment", { task_id: ownersTask.id, body: "Reply", parent_id: parentId }))!, /replying to is no longer available/);
    assert.equal(await prisma.taskComment.count({ where: { task_id: ownersTask.id } }), 0);
    assert.ok(errorOf(await invoke(outsider, "add_comment", { task_id: ownersTask.id, body: "Hi" })));

    // A contributor moves only tasks they created or are assigned; an outsider none.
    assert.match(errorOf(await invoke(helper, "update_task_status", { task_id: ownersTask.id, status: "IN_PROGRESS" }))!, /permission/);
    assert.equal(errorOf(await invoke(outsider, "update_task_status", { task_id: ownersTask.id, status: "IN_PROGRESS" })), "Task unavailable.");
    assert.equal((await prisma.task.findUniqueOrThrow({ where: { id: ownersTask.id } })).status, "TO_DO");

    // Periods are whole Warsaw days, also when the clocks change.
    const created = await invoke(owner, "list_tasks", { project_id: project.id, from: "2026-10-25", to: "2026-10-25", date_field: "created_at" });
    assert.ok(created.ok);
    assert.deepEqual((created.value as { tasks: { title: string }[] }).tasks.map(({ title }) => title).sort(), ["Early on the 25th", "Late on the 25th"]);
    for (const args of [
      { project_id: project.id, from: "2026-10-26", to: "2026-10-25", date_field: "created_at" },
      { project_id: project.id, from: "2026-10-25", to: "2026-10-25" },
      { project_id: project.id, last_week: true, from: "2026-10-25", date_field: "created_at" },
    ]) assert.ok(errorOf(await invoke(owner, "list_tasks", args)), JSON.stringify(args));
    assert.match(errorOf(await invoke(owner, "summarize_week", { week_start: "2026-10-27" }))!, /Monday/);
    assert.ok((await invoke(owner, "summarize_week", { week_start: "2026-10-26" })).ok);
  } finally {
    await prisma.documentTemplate.deleteMany({ where: { name: { startsWith: name } } });
    await prisma.project.deleteMany({ where: { name } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.$disconnect();
  }
});
