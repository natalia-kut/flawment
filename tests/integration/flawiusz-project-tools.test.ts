import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { turnContext } from "../../lib/flawiusz/turn-context";
import { runTool, type ToolResult } from "../../lib/flawiusz/tools/tool-list";
import { prisma } from "../../lib/prisma";
import { addDays, workspaceToday } from "../../lib/time-off/dates";

const errorOf = (result: ToolResult) => (result.ok ? null : result.error);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const valueOf = (result: ToolResult) => { assert.ok(result.ok, errorOf(result) ?? ""); return result.value as any; };

test("Flawiusz runs projects, deletes tasks and records time off within the app's rules", async () => {
  const name = `flawiusz-project-${randomUUID().slice(0, 8)}`;
  const users: number[] = [];
  let teamId: number | undefined;
  try {
    const team = await prisma.team.create({ data: { name, name_key: name } });
    teamId = team.id;
    for (const suffix of ["owner", "helper", "teammate", "outsider"]) {
      const user = await prisma.user.create({ data: {
        username: `${name}-${suffix}`, email: `${name}-${suffix}@example.test`, first_name: suffix, last_name: "Project", password: "unused",
        ...(["owner", "teammate"].includes(suffix) ? { team_id: team.id } : {}),
      } });
      users.push(user.id);
    }
    const [owner, helper, teammate, outsider] = users.map((id) => ({ id, role: "USER" }) as const);
    const invoke = (actor: typeof owner, tool: string, args: unknown) => runTool(tool, args, { actor, chosenProjectId: undefined });

    const project = await prisma.project.create({ data: {
      name, description: "Kept", start_date: new Date("2026-01-01"), owner_id: owner.id, status: "IN_PROGRESS",
      memberships: { create: [{ user_id: owner.id, role: "OWNER" }, { user_id: helper.id, role: "CONTRIBUTOR" }] },
      tasks: { create: [{ title: "Owner's", created_by: owner.id }, { title: "Helper's", created_by: helper.id, status: "COMPLETED" }] },
    }, include: { tasks: { orderBy: { id: "asc" } } } });
    const [ownersTask, helpersTask] = project.tasks;

    // Every turn starts with who is asking and what they may do where.
    assert.match(await turnContext(owner), new RegExp(`"name":"${name}","status":"IN_PROGRESS","my_role":"OWNER","can_manage":true`));
    assert.match(await turnContext(helper), /"my_role":"CONTRIBUTOR","can_manage":false/);
    assert.ok(!(await turnContext(outsider)).includes(name));
    assert.equal(valueOf(await invoke(owner, "get_project", { project_id: project.id })).can_manage, true);
    assert.equal(valueOf(await invoke(helper, "get_project", { project_id: project.id })).can_manage, false);

    // Saved dates come back with their weekday.
    const added = valueOf(await invoke(owner, "create_task", { project_id: project.id, title: "Dated", deadline: "2026-12-25" }));
    assert.deepEqual(added, { id: added.id, title: "Dated", project_id: project.id, deadline: "2026-12-25", deadline_weekday: "Friday" });

    // Comments across the project, finished tasks included, newest first.
    for (const [task, body] of [[ownersTask, "First"], [helpersTask, "Second"]] as const) {
      assert.ok((await invoke(helper, "add_comment", { task_id: task.id, body })).ok);
    }
    const comments = valueOf(await invoke(owner, "list_comments", { project_id: project.id }));
    assert.equal(comments.total, 2);
    assert.deepEqual(comments.comments.map((comment: { body: string; task: { title: string } }) => [comment.body, comment.task.title]), [["Second", "Helper's"], ["First", "Owner's"]]);
    assert.equal(valueOf(await invoke(outsider, "list_comments", { project_id: project.id })).total, 0);

    // Stages: only for who manages the project; fields not given stay.
    assert.match(errorOf(await invoke(helper, "create_stage", { project_id: project.id, name: "Launch" }))!, /permission/);
    const stage = valueOf(await invoke(owner, "create_stage", { project_id: project.id, name: "Launch", description: "Go", deadline: "2027-01-29" }));
    assert.equal(stage.deadline_weekday, "Friday");
    assert.ok((await invoke(owner, "update_stage", { stage_id: stage.id, name: "After launch" })).ok);
    const saved = await prisma.projectStage.findUniqueOrThrow({ where: { id: stage.id } });
    assert.deepEqual([saved.name, saved.description, saved.deadline?.toISOString().slice(0, 10)], ["After launch", "Go", "2027-01-29"]);
    assert.ok((await invoke(owner, "update_stage", { stage_id: stage.id, deadline: null })).ok);
    assert.equal((await prisma.projectStage.findUniqueOrThrow({ where: { id: stage.id } })).deadline, null);
    assert.equal(errorOf(await invoke(outsider, "update_stage", { stage_id: stage.id, name: "Nope" })), "Stage unavailable.");

    // The project itself.
    assert.match(errorOf(await invoke(helper, "update_project", { project_id: project.id, status: "COMPLETED" }))!, /permission/);
    assert.ok((await invoke(owner, "update_project", { project_id: project.id, status: "COMPLETED", end_date: "2026-12-31" })).ok);
    const closed = await prisma.project.findUniqueOrThrow({ where: { id: project.id } });
    assert.deepEqual([closed.status, closed.name, closed.description, closed.end_date?.toISOString().slice(0, 10)], ["COMPLETED", name, "Kept", "2026-12-31"]);
    assert.ok(errorOf(await invoke(owner, "update_project", { project_id: project.id })));

    // Members: any active person, as in the app, but only by who manages the project.
    assert.match(errorOf(await invoke(helper, "add_project_member", { project_id: project.id, user_id: teammate.id }))!, /permission/);
    assert.equal(errorOf(await invoke(outsider, "add_project_member", { project_id: project.id, user_id: outsider.id })), "Project unavailable.");
    assert.match(errorOf(await invoke(owner, "add_project_member", { project_id: project.id, user_id: helper.id }))!, /already a project member/);
    assert.equal(valueOf(await invoke(owner, "add_project_member", { project_id: project.id, user_id: teammate.id })).role, "CONTRIBUTOR");
    await prisma.user.update({ where: { id: outsider.id }, data: { is_active: false } });
    assert.match(errorOf(await invoke(owner, "add_project_member", { project_id: project.id, user_id: outsider.id }))!, /active user/);

    // Deleting only prepares a card, and only for tasks the person may delete.
    assert.match(errorOf(await invoke(helper, "delete_tasks", { task_ids: [ownersTask.id, helpersTask.id] }))!, /did not add: Owner's/);
    assert.ok(errorOf(await invoke(outsider, "delete_tasks", { task_ids: [ownersTask.id] })));
    assert.deepEqual(valueOf(await invoke(helper, "delete_tasks", { task_ids: [helpersTask.id] })).tasks, [{ id: helpersTask.id, title: "Helper's", project: { id: project.id, name } }]);
    assert.equal(await prisma.task.count({ where: { project_id: project.id } }), 3);

    // Time off: one's own, with the app's checks.
    const from = addDays(workspaceToday(), 20);
    const absence = valueOf(await invoke(helper, "add_time_off", { type: "VACATION", from, to: addDays(from, 1) }));
    assert.match(errorOf(await invoke(helper, "add_time_off", { type: "OTHER", from }))!, /already have time off/);
    const range = { from, to: addDays(from, 2) };
    assert.equal(valueOf(await invoke(helper, "list_absences", range)).absences[0].absence_id, absence.id);
    assert.equal(valueOf(await invoke(owner, "list_absences", range)).absences[0].absence_id, undefined);
    assert.match(errorOf(await invoke(owner, "remove_time_off", { absence_id: absence.id }))!, /no longer exists/);
    assert.ok((await invoke(helper, "remove_time_off", { absence_id: absence.id })).ok);
    assert.equal(await prisma.absence.count({ where: { user_id: helper.id } }), 0);
  } finally {
    await prisma.project.deleteMany({ where: { name } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    if (teamId) await prisma.team.delete({ where: { id: teamId } });
    await prisma.$disconnect();
  }
});
