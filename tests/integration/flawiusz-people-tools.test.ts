import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { emailRecipients, EmailError, prepareEmailDraft } from "../../lib/flawiusz/email";
import { runTool, type ToolResult } from "../../lib/flawiusz/tools/tool-list";
import { prisma } from "../../lib/prisma";
import { addDays, workspaceToday } from "../../lib/time-off/dates";

const errorOf = (result: ToolResult) => (result.ok ? null : result.error);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const valueOf = (result: ToolResult) => { assert.ok(result.ok, errorOf(result) ?? ""); return result.value as any; };

test("Flawiusz knows who is asking, and shows people, absences, counts and edits within the app's rules", async () => {
  const name = `flawiusz-people-${randomUUID().slice(0, 8)}`;
  const users: number[] = [];
  let teamId: number | undefined;
  try {
    const team = await prisma.team.create({ data: { name, name_key: name } });
    teamId = team.id;
    for (const suffix of ["owner", "helper", "teammate", "outsider"]) {
      const user = await prisma.user.create({ data: {
        username: `${name}-${suffix}`, email: `${name}-${suffix}@example.test`, first_name: suffix, last_name: "People", password: "unused",
        ...(suffix === "owner" ? { pronouns: "she/her", team_id: team.id, team_lead: true } : {}),
        ...(suffix === "teammate" ? { team_id: team.id } : {}),
      } });
      users.push(user.id);
    }
    const [ownerId, helperId, teammateId, outsiderId] = users;
    const owner = { id: ownerId, role: "USER" } as const;
    const helper = { id: helperId, role: "USER" } as const;
    const outsider = { id: outsiderId, role: "USER" } as const;
    const invoke = (actor: typeof owner, tool: string, args: unknown) => runTool(tool, args, { actor, chosenProjectId: undefined });
    const today = workspaceToday();

    const project = await prisma.project.create({ data: {
      name, start_date: new Date("2026-01-01"), owner_id: ownerId, status: "IN_PROGRESS",
      memberships: { create: [{ user_id: ownerId, role: "OWNER" }, { user_id: helperId, role: "CONTRIBUTOR" }] },
      stages: { create: [{ name: "Design" }] },
      tasks: { create: [
        { title: "Overdue", created_by: ownerId, assigned_to: helperId, deadline: new Date(addDays(today, -3)) },
        { title: "Done late", created_by: ownerId, assigned_to: helperId, deadline: new Date(addDays(today, -3)), status: "COMPLETED" },
        { title: "Later", created_by: ownerId, assigned_to: ownerId, deadline: new Date(addDays(today, 10)) },
        { title: "Helper's own", created_by: helperId, assigned_to: helperId },
      ] },
    }, include: { tasks: { orderBy: { id: "asc" } }, stages: true } });
    const [overdueTask, , laterTask, helpersTask] = project.tasks;

    // Who "I" am, with pronouns for languages with grammatical gender.
    const me = valueOf(await invoke(owner, "get_current_user", {}));
    assert.equal(me.name, "owner People");
    assert.equal(me.pronouns, "she/her");
    assert.equal(me.team, name);
    assert.deepEqual(me.projects.map((item: { id: number; my_role: string }) => [item.id, item.my_role]), [[project.id, "OWNER"]]);

    // Projects come with their status and the user's role; a project shows its stages.
    const projects = valueOf(await invoke(owner, "list_projects", {}));
    assert.deepEqual(projects.find((item: { id: number }) => item.id === project.id), {
      id: project.id, name, status: "IN_PROGRESS", start_date: "2026-01-01", end_date: null, my_role: "OWNER", open_tasks: 3,
    });
    assert.deepEqual(valueOf(await invoke(owner, "get_project", { project_id: project.id })).stages.map((stage: { name: string }) => stage.name), ["Design"]);

    // Open and overdue filters, with the total that matches.
    const overdue = valueOf(await invoke(owner, "list_tasks", { project_id: project.id, overdue: true }));
    assert.equal(overdue.total, 1);
    assert.deepEqual(overdue.tasks.map((task: { title: string }) => task.title), ["Overdue"]);
    assert.equal(valueOf(await invoke(owner, "list_tasks", { project_id: project.id, open: true })).total, 3);
    assert.equal(valueOf(await invoke(owner, "list_tasks", { project_id: project.id, statuses: ["COMPLETED"] })).total, 1);
    assert.ok(valueOf(await invoke(owner, "list_tasks", { project_id: project.id, this_week: true })).date_range.from <= today);
    assert.ok(errorOf(await invoke(owner, "list_tasks", { this_week: true, last_week: true })));

    // Workload per person.
    const counts = valueOf(await invoke(owner, "count_tasks", { group_by: "assignee", project_id: project.id }));
    const helperCounts = counts.groups.find((group: { id: number }) => group.id === helperId);
    assert.deepEqual([helperCounts.total, helperCounts.open, helperCounts.overdue], [3, 2, 1]);
    assert.equal(valueOf(await invoke(outsider, "count_tasks", { group_by: "project", project_id: project.id })).groups.length, 0);

    // Edits keep the task rules: a contributor changes only what they added.
    assert.ok((await invoke(owner, "update_task", { task_id: laterTask.id, priority: "HIGH", stage_id: project.stages[0].id, deadline: null })).ok);
    const later = await prisma.task.findUniqueOrThrow({ where: { id: laterTask.id } });
    assert.deepEqual([later.priority, later.stage_id, later.deadline, later.title], ["HIGH", project.stages[0].id, null, "Later"]);
    assert.match(errorOf(await invoke(helper, "update_task", { task_id: overdueTask.id, title: "Mine" }))!, /only edit tasks you added/);
    assert.ok((await invoke(helper, "update_task", { task_id: helpersTask.id, title: "Renamed" })).ok);
    assert.equal(errorOf(await invoke(outsider, "update_task", { task_id: helpersTask.id, title: "Nope" })), "Task unavailable.");

    // Comments come with the task.
    assert.ok((await invoke(helper, "add_comment", { task_id: helpersTask.id, body: "On it" })).ok);
    const task = valueOf(await invoke(owner, "get_task", { task_id: helpersTask.id }));
    assert.deepEqual(task.comments.map((comment: { author: string; body: string }) => [comment.author, comment.body]), [["helper People", "On it"]]);
    assert.equal(task.added_by, "helper People");

    // People: those on shared projects and in the same team, nobody else.
    const people = valueOf(await invoke(owner, "find_people", { search: "People" })).people.map((person: { id: number }) => person.id);
    assert.deepEqual(people.sort(), [ownerId, helperId, teammateId].sort());
    assert.deepEqual(valueOf(await invoke(helper, "find_people", { search: "People" })).people.map((person: { id: number }) => person.id).sort(), [ownerId, helperId].sort());

    // Absences: the reason only for the person themselves and their team lead.
    await prisma.absence.createMany({ data: [
      { user_id: helperId, type: "SICK_LEAVE", start_date: new Date(today), end_date: new Date(addDays(today, 1)) },
      { user_id: teammateId, type: "VACATION", start_date: new Date(addDays(today, 2)), end_date: new Date(addDays(today, 3)) },
      { user_id: outsiderId, type: "VACATION", start_date: new Date(today), end_date: new Date(today) },
    ] });
    const ownerView = valueOf(await invoke(owner, "list_absences", {})).absences;
    assert.deepEqual(ownerView.map((absence: { person: { id: number }; type?: string }) => [absence.person.id, absence.type]), [
      [helperId, undefined], [teammateId, "Vacation"],
    ]);
    const helperView = valueOf(await invoke(helper, "list_absences", {})).absences;
    assert.deepEqual(helperView.map((absence: { person: { id: number }; type?: string }) => [absence.person.id, absence.type]), [[helperId, "Sick leave"]]);
    assert.ok(errorOf(await invoke(owner, "list_absences", { from: today, to: addDays(today, 100) })));

    // Notifications are read without marking them read.
    const notes = valueOf(await invoke(helper, "list_notifications", {}));
    assert.equal(typeof notes.unread, "number");

    // Email only to people the sender works with.
    assert.deepEqual((await emailRecipients(owner, [helperId, teammateId])).map((person) => person.id), [helperId, teammateId]);
    await assert.rejects(emailRecipients(helper, [teammateId]), EmailError);
    const smtp = process.env.SMTP_URL;
    delete process.env.SMTP_URL;
    try {
      await assert.rejects(prepareEmailDraft(owner, { recipient_ids: [helperId], subject: "Hi", body: "Hello" }), /not set up/);
    } finally {
      if (smtp !== undefined) process.env.SMTP_URL = smtp;
    }
  } finally {
    await prisma.project.deleteMany({ where: { name } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    if (teamId) await prisma.team.delete({ where: { id: teamId } });
    await prisma.$disconnect();
  }
});
