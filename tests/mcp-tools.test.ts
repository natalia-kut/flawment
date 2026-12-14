import test from "node:test";
import assert from "node:assert/strict";
import { mcpToolNames, mcpTools, mcpWriteTools } from "../lib/mcp/server";
import { runDefinedTool } from "../lib/flawiusz/tools/tool-list";

test("MCP exposes only named Flawiusz tools, none of them chat-only", () => {
  const tools = mcpTools();
  assert.deepEqual(tools.map((tool) => tool.name), [...mcpToolNames]);
  for (const tool of tools) assert.equal(tool.show, undefined, `${tool.name} draws in the chat`);
});

test("write tools have names of their own", () => {
  const names = [...mcpToolNames, ...mcpWriteTools().map((tool) => tool.name)];
  assert.equal(new Set(names).size, names.length);
});

test("the template format does not tell an MCP client it cannot save, nor point it to chat tools", async () => {
  const format = mcpTools().find((tool) => tool.name === "get_template_format")!;
  const result = await runDefinedTool(format, {}, { chosenProjectId: undefined, client: "mcp" });
  assert.ok(result.ok);
  const { reminder } = result.value as { reminder: string };
  assert.doesNotMatch(reminder, /cannot save|propose_template/);
  assert.match(reminder, /save_template only if you have it/);
});

test("no MCP tool description points to chat-only tools", () => {
  const chatOnly = /propose_template|ask_project|propose_project_plan|proposal/;
  for (const tool of [...mcpTools(), ...mcpWriteTools()]) assert.doesNotMatch(tool.description, chatOnly, tool.name);
});
