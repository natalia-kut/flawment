import test from "node:test";
import assert from "node:assert/strict";
import { mcpToolNames, mcpTools, mcpWriteTools } from "../lib/mcp/server";

test("MCP exposes only named Flawiusz tools, none of them chat-only", () => {
  const tools = mcpTools();
  assert.deepEqual(tools.map((tool) => tool.name), [...mcpToolNames]);
  for (const tool of tools) assert.equal(tool.show, undefined, `${tool.name} draws in the chat`);
});

test("write tools have names of their own", () => {
  const names = [...mcpToolNames, ...mcpWriteTools().map((tool) => tool.name)];
  assert.equal(new Set(names).size, names.length);
});
