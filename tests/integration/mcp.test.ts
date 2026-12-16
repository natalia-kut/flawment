import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer, type AddressInfo } from "node:net";
import { prisma } from "../../lib/prisma";
import { workspaceToday } from "../../lib/time-off/dates";
import { createApiToken } from "../../lib/auth/api-tokens";
import { POST, GET } from "../../app/api/mcp/route";

function tokenFor(userId: number, scope: string) {
  const data = new FormData();
  data.set("name", "MCP test"); data.set("scopes", scope); data.set("days", "30");
  return createApiToken(userId, data).then(({ token }) => token);
}

/** Just enough of an SMTP server to see what would be sent. */
async function fakeSmtp() {
  const messages: string[] = [];
  const server = createServer((socket) => {
    let data = false;
    let text = "";
    const say = (line: string) => socket.write(line + "\r\n");
    say("220 test");
    socket.on("error", () => {});
    socket.on("data", (chunk) => {
      text += chunk.toString();
      for (;;) {
        const end = text.indexOf(data ? "\r\n.\r\n" : "\r\n");
        if (end < 0) return;
        const part = text.slice(0, end);
        text = text.slice(end + (data ? 5 : 2));
        if (data) {
          messages.push(part);
          data = false;
          say("250 ok");
        } else if (part === "DATA") {
          data = true;
          say("354 go");
        } else if (part === "QUIT") {
          say("221 bye");
          socket.end();
        } else say("250 ok");
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { messages, url: `smtp://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close() };
}

let nextId = 1;
async function rpc(token: string | null, method: string, params: object = {}) {
  const response = await POST(new Request("http://localhost/api/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json", accept: "application/json, text/event-stream",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
  }));
  return { status: response.status, body: await response.json() };
}

const callResult = (body: { result: { content: { text: string }[]; isError?: boolean } }) =>
  ({ isError: body.result.isError ?? false, value: JSON.parse(body.result.content[0].text) });

test("an MCP client reads what the token's owner may see, and nothing else", async () => {
  const prefix = "mcp-test-" + randomUUID().slice(0, 8);
  try {
    const person = (name: string) => prisma.user.create({ data: {
      username: prefix + name, email: `${prefix}${name}@example.test`, password: "x", first_name: name, last_name: "Mcp",
    } });
    const owner = await person("Olga");
    const outsider = await person("Ula");
    const project = await prisma.project.create({ data: {
      name: prefix + " site", start_date: new Date("2026-01-01"), owner_id: owner.id,
      memberships: { create: { user_id: owner.id, role: "OWNER" } },
      tasks: { create: { title: "Ship it", created_by: owner.id, assigned_to: owner.id, description: "Before Friday" } },
    }, include: { tasks: true } });
    const token = await tokenFor(owner.id, "MCP_READ");

    // Only an access token for AI assistants opens it.
    assert.equal((await rpc(null, "tools/list")).status, 401);
    assert.equal((await rpc(await tokenFor(owner.id, "CALENDAR"), "tools/list")).status, 401);
    assert.equal((await GET()).status, 405);

    const listed = await rpc(token, "tools/list");
    assert.equal(listed.status, 200);
    const tools = listed.body.result.tools as { name: string; annotations: { readOnlyHint: boolean } }[];
    assert.deepEqual(tools.map((tool) => tool.name), [
      "get_current_date", "get_current_user", "list_projects", "get_project", "get_project_health", "list_tasks", "get_task", "list_comments", "count_tasks",
      "summarize_week", "find_people", "list_absences", "list_notifications", "find_planning_candidates",
      "get_template_format", "list_templates", "render_document",
    ]);
    assert.ok(tools.every((tool) => tool.annotations.readOnlyHint));

    const projects = callResult((await rpc(token, "tools/call", { name: "list_projects", arguments: {} })).body);
    assert.ok(projects.value.some((item: { id: number }) => item.id === project.id));

    const task = callResult((await rpc(token, "tools/call", { name: "get_task", arguments: { task_id: project.tasks[0].id } })).body);
    assert.equal(task.value.title, "Ship it");
    assert.equal(task.value.description, "Before Friday");

    // Staffing a new project is for those who may start one; Olga has no leading job title.
    const staffing = (await rpc(token, "tools/call", { name: "find_planning_candidates", arguments: { from: "2026-01-05", to: "2026-01-09" } })).body;
    assert.equal(staffing.result.isError, true);
    assert.match(staffing.result.content[0].text, /Only managers/);

    const mine = callResult((await rpc(token, "tools/call", { name: "list_tasks", arguments: { mine: true } })).body);
    assert.deepEqual(mine.value.tasks.map((item: { id: number }) => item.id), [project.tasks[0].id]);

    // The template format does not send an MCP client to the chat's own tools.
    const format = (await rpc(token, "tools/call", { name: "get_template_format", arguments: {} })).body.result.content[0].text as string;
    assert.equal(format.includes("propose_template"), false);
    assert.doesNotMatch(format, /cannot save templates/);
    assert.match(format, /save_template only if you have it/);

    // A document from a built-in template, with the project's own data.
    const templates = callResult((await rpc(token, "tools/call", { name: "list_templates", arguments: {} })).body);
    assert.ok(templates.value.some((template: { id: string }) => template.id === "builtin-status-report"));
    const document = (await rpc(token, "tools/call", { name: "render_document", arguments: { template_id: "builtin-status-report", project_id: project.id } })).body.result;
    assert.equal(document.isError ?? false, false);
    const markdown = JSON.parse(document.content[0].text) as string;
    assert.ok(markdown.startsWith(`# ${prefix} site`));
    assert.match(markdown, /Owner: Olga Mcp/);

    // Someone outside the project sees neither the project nor its task.
    const other = await tokenFor(outsider.id, "MCP_READ");
    const theirs = callResult((await rpc(other, "tools/call", { name: "list_projects", arguments: {} })).body);
    assert.equal(theirs.value.some((item: { id: number }) => item.id === project.id), false);
    const refused = async (tokenUsed: string, name: string, args: object) => {
      const { body } = await rpc(tokenUsed, "tools/call", { name, arguments: args });
      return Boolean(body.error || body.result?.isError);
    };
    assert.ok(await refused(other, "get_task", { task_id: project.tasks[0].id }));
    assert.ok(await refused(other, "render_document", { template_id: "builtin-status-report", project_id: project.id }));

    // Chat-only tools are not there, and arguments are checked.
    assert.ok(await refused(token, "ask_project", {}));
    assert.ok(await refused(token, "get_task", { task_id: "12" }));
  } finally {
    await prisma.project.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.user.deleteMany({ where: { username: { startsWith: prefix } } });
    await prisma.$disconnect();
  }
});

test("a token that allows changes adds tasks, moves them, comments and saves templates, as the app would", async () => {
  const prefix = "mcpw-test-" + randomUUID().slice(0, 8);
  try {
    const person = (name: string) => prisma.user.create({ data: {
      username: prefix + name, email: `${prefix}${name}@example.test`, password: "x", first_name: name, last_name: "Mcp",
    } });
    const owner = await person("Olga");
    const helper = await person("Wit");
    const outsider = await person("Ula");
    const project = await prisma.project.create({ data: {
      name: prefix + " site", start_date: new Date("2026-01-01"), owner_id: owner.id,
      memberships: { create: [{ user_id: owner.id, role: "OWNER" }, { user_id: helper.id, role: "CONTRIBUTOR" }] },
    } });
    const ownerToken = await tokenFor(owner.id, "MCP_WRITE");
    const helperToken = await tokenFor(helper.id, "MCP_WRITE");
    const readOnly = await tokenFor(owner.id, "MCP_READ");
    const call = async (token: string, name: string, args: object) => {
      const { body } = await rpc(token, "tools/call", { name, arguments: args });
      const error = body.error?.message ?? (body.result?.isError ? body.result.content[0].text : null);
      return error ? { error: error as string } : { value: JSON.parse(body.result.content[0].text) };
    };

    // Changing includes reading; a read-only token sees no write tool and cannot call one.
    const tools = (await rpc(ownerToken, "tools/list")).body.result.tools as { name: string; annotations: { readOnlyHint: boolean; destructiveHint: boolean } }[];
    assert.ok(["create_task", "update_task", "update_task_status", "add_comment", "save_template", "list_tasks"].every((name) => tools.some((tool) => tool.name === name)));
    assert.ok(["create_stage", "update_stage", "update_project", "add_project_member", "add_time_off", "remove_time_off"].every((name) => tools.some((tool) => tool.name === name)));
    // The chat's cards are not here; the tools that act at once are marked as such.
    assert.equal(tools.some((tool) => ["draft_email", "delete_tasks"].includes(tool.name)), false);
    assert.ok(tools.filter((tool) => ["send_email", "delete_task", "delete_stage", "remove_project_member"].includes(tool.name)).every((tool) => tool.annotations.destructiveHint));
    assert.equal(tools.find((tool) => tool.name === "create_task")!.annotations.readOnlyHint, false);
    const annotations = (name: string) => tools.find((tool) => tool.name === name)!.annotations;
    assert.equal(annotations("create_task").destructiveHint, false);
    assert.equal(annotations("save_template").destructiveHint, true);
    assert.equal(annotations("remove_time_off").destructiveHint, true);
    assert.equal(((await rpc(readOnly, "tools/list")).body.result.tools as { name: string }[]).some((tool) => tool.name === "create_task"), false);
    assert.ok((await call(readOnly, "create_task", { project_id: project.id, title: "Nope" })).error);

    // A task, assigned through the same service as the app: the assignee is notified.
    const created = await call(ownerToken, "create_task", { project_id: project.id, title: "Write the release notes", assignee_id: helper.id, deadline: "2026-12-20" });
    const taskId = created.value.id as number;
    assert.equal((await prisma.task.findUniqueOrThrow({ where: { id: taskId } })).assigned_to, helper.id);
    assert.equal(await prisma.notification.count({ where: { user_id: helper.id, type: "TASK_ASSIGNED", task_id: taskId } }), 1);

    // The app's rules hold: a contributor assigns only to themselves, an outsider adds nothing.
    assert.equal((await call(helperToken, "create_task", { project_id: project.id, title: "For Olga", assignee_id: owner.id })).error, "You can assign tasks only to yourself.");
    assert.match((await call(await tokenFor(outsider.id, "MCP_WRITE"), "create_task", { project_id: project.id, title: "Mine" })).error!, /permission/);

    // Moving a task and commenting on it, as the assignee: the creator hears of both.
    assert.deepEqual((await call(helperToken, "update_task_status", { task_id: taskId, status: "IN_PROGRESS" })).value, { id: taskId, status: "IN_PROGRESS" });
    assert.equal((await prisma.task.findUniqueOrThrow({ where: { id: taskId } })).status, "IN_PROGRESS");
    assert.ok((await call(helperToken, "add_comment", { task_id: taskId, body: "Drafted, **review** please." })).value.id);
    assert.equal(await prisma.notification.count({ where: { user_id: owner.id, task_id: taskId, type: { in: ["TASK_STATUS", "TASK_COMMENT"] } } }), 2);

    // The project itself, for who manages it; time off only for the token's owner.
    const stage = await call(ownerToken, "create_stage", { project_id: project.id, name: "Launch", deadline: "2027-01-29" });
    assert.ok((await call(ownerToken, "update_stage", { stage_id: stage.value.id, name: "After launch" })).value.updated);
    assert.equal((await prisma.projectStage.findFirstOrThrow({ where: { project_id: project.id } })).name, "After launch");
    assert.match((await call(helperToken, "create_stage", { project_id: project.id, name: "Mine" })).error!, /permission/);
    assert.ok((await call(ownerToken, "update_project", { project_id: project.id, status: "IN_PROGRESS" })).value.updated);
    assert.match((await call(helperToken, "update_project", { project_id: project.id, status: "COMPLETED" })).error!, /permission/);
    assert.match((await call(helperToken, "add_project_member", { project_id: project.id, user_id: outsider.id })).error!, /permission/);
    assert.equal((await call(ownerToken, "add_project_member", { project_id: project.id, user_id: outsider.id })).value.name, "Ula Mcp");
    const day = workspaceToday();
    const absence = await call(helperToken, "add_time_off", { type: "VACATION", from: day });
    assert.match((await call(ownerToken, "remove_time_off", { absence_id: absence.value.id })).error!, /no longer exists/);
    assert.ok((await call(helperToken, "remove_time_off", { absence_id: absence.value.id })).value.removed);
    assert.ok((await call(readOnly, "add_time_off", { type: "VACATION", from: day })).error);

    // Deleting names the task, so what the user approved is what goes; contributors delete only their own.
    const spare = (await call(ownerToken, "create_task", { project_id: project.id, title: "Spare" })).value.id;
    assert.match((await call(ownerToken, "delete_task", { task_id: spare, title: "Something else" })).error!, /different title/);
    assert.match((await call(helperToken, "delete_task", { task_id: spare, title: "Spare" })).error!, /only delete tasks they added/);
    assert.equal(await prisma.task.count({ where: { id: spare } }), 1);
    assert.ok((await call(ownerToken, "delete_task", { task_id: spare, title: "Spare" })).value.deleted);
    assert.equal(await prisma.task.count({ where: { id: spare } }), 0);
    assert.ok((await call(readOnly, "delete_task", { task_id: taskId, title: "Write the release notes" })).error);

    // So do stages and members.
    assert.equal((await call(readOnly, "get_project_health", { project_id: project.id })).value.project.id, project.id);
    assert.match((await call(ownerToken, "delete_stage", { stage_id: stage.value.id, name: "Launch" })).error!, /Nothing was removed/);
    assert.match((await call(helperToken, "delete_stage", { stage_id: stage.value.id, name: "After launch" })).error!, /manage the project/);
    assert.ok((await call(ownerToken, "delete_stage", { stage_id: stage.value.id, name: "After launch" })).value.removed);
    assert.equal(await prisma.projectStage.count({ where: { project_id: project.id } }), 0);
    const member = { project_id: project.id, user_id: outsider.id };
    assert.match((await call(ownerToken, "remove_project_member", { ...member, name: "Wit Mcp" })).error!, /Nothing was removed/);
    assert.ok((await call(readOnly, "remove_project_member", { ...member, name: "Ula Mcp" })).error);
    assert.ok((await call(ownerToken, "remove_project_member", { ...member, name: "Ula Mcp" })).value.removed);

    // Email goes at once, only to people the sender works with, under their right names.
    const smtp = await fakeSmtp();
    const before = process.env.SMTP_URL;
    process.env.SMTP_URL = smtp.url;
    try {
      const stranger = await person("Iga");
      const email = (recipients: object[]) => ({ recipients, subject: "Release", body: "Is it ready?" });
      assert.match((await call(ownerToken, "send_email", email([{ id: helper.id, name: "Ula Mcp" }]))).error!, /Nothing was sent/);
      assert.match((await call(ownerToken, "send_email", email([{ id: stranger.id, name: "Iga Mcp" }]))).error!, /people you work with/);
      assert.ok((await call(readOnly, "send_email", email([{ id: helper.id, name: "Wit Mcp" }]))).error);
      assert.equal(smtp.messages.length, 0);
      assert.deepEqual((await call(ownerToken, "send_email", email([{ id: helper.id, name: "Wit Mcp" }]))).value, { sent: 1, not_reached: [] });
      assert.equal(smtp.messages.length, 1);
      assert.ok(smtp.messages[0].includes(`To: ${helper.email}`));
      assert.ok(smtp.messages[0].includes(`Reply-To: ${owner.email}`));
    } finally {
      smtp.close();
      if (before === undefined) delete process.env.SMTP_URL;
      else process.env.SMTP_URL = before;
    }

    // A template, saved for the project.
    const saved = await call(ownerToken, "save_template", {
      name: prefix + " email", project_id: project.id, blocks: [{ id: "intro", type: "text", text: "Status: {{scheduleHealth}}." }],
    });
    const template = await prisma.documentTemplate.findFirstOrThrow({ where: { owner_id: owner.id, name: prefix + " email" } });
    assert.equal(saved.value.id, `custom-${template.id}`);
    assert.equal(template.project_id, project.id);
  } finally {
    await prisma.documentTemplate.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.project.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.user.deleteMany({ where: { username: { startsWith: prefix } } });
    await prisma.$disconnect();
  }
});
