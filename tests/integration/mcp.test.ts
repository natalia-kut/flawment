import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../../lib/prisma";
import { createApiToken } from "../../lib/auth/api-tokens";
import { POST, GET } from "../../app/api/mcp/route";

function tokenFor(userId: number, scope: string) {
  const data = new FormData();
  data.set("name", "MCP test"); data.set("scopes", scope); data.set("days", "30");
  return createApiToken(userId, data).then(({ token }) => token);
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
      "get_current_date", "list_projects", "get_project", "list_tasks", "get_task", "get_template_format", "list_templates", "render_document",
    ]);
    assert.ok(tools.every((tool) => tool.annotations.readOnlyHint));

    const projects = callResult((await rpc(token, "tools/call", { name: "list_projects", arguments: {} })).body);
    assert.ok(projects.value.some((item: { id: number }) => item.id === project.id));

    const task = callResult((await rpc(token, "tools/call", { name: "get_task", arguments: { task_id: project.tasks[0].id } })).body);
    assert.equal(task.value.title, "Ship it");
    assert.equal(task.value.description, "Before Friday");

    const mine = callResult((await rpc(token, "tools/call", { name: "list_tasks", arguments: { mine: true } })).body);
    assert.deepEqual(mine.value.tasks.map((item: { id: number }) => item.id), [project.tasks[0].id]);

    // The template format does not send an MCP client to the chat's own tools.
    const format = (await rpc(token, "tools/call", { name: "get_template_format", arguments: {} })).body.result.content[0].text as string;
    assert.equal(format.includes("propose_template"), false);
    assert.match(format, /MCP cannot save templates/);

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
