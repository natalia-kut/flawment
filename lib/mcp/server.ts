import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Actor } from "@/lib/rbac";
import type { ApiScope } from "@/src/generated/prisma/enums";
import type { FlawiuszTool } from "@/lib/flawiusz/tools/define";
import { flawiuszTools, runDefinedTool } from "@/lib/flawiusz/tools/tool-list";
import { addCommentTool, createTaskTool, updateTaskStatus } from "./write-tools";

/**
 * The Flawiusz tools that MCP clients may call: read-only, and none that draws
 * buttons or cards in the chat (`show`). A tool reaches MCP only by being named
 * here, never by being added to Flawiusz.
 */
export const mcpToolNames = [
  "get_current_date", "list_projects", "get_project", "list_tasks", "get_task",
  "get_template_format", "list_templates", "render_document",
] as const;

// Its chat card (`show`) is never drawn here: MCP only runs it.
const mcpFlawiuszWriteNames = ["save_template"] as const;

function flawiuszTool(name: string) {
  const tool = flawiuszTools.find((candidate) => candidate.name === name);
  if (!tool) throw new Error(`MCP tool ${name} is not a Flawiusz tool.`);
  return tool;
}

export function mcpTools() {
  return mcpToolNames.map(flawiuszTool);
}

/** For tokens that allow changes. */
export function mcpWriteTools(): FlawiuszTool[] {
  return [createTaskTool, updateTaskStatus, addCommentTool, ...mcpFlawiuszWriteNames.map(flawiuszTool)];
}

/** A server for one request, acting as the person the access token belongs to, with what the token allows. */
export function createMcpServer(actor: Actor & { scopes: ApiScope[] }) {
  const server = new McpServer({ name: "flawment", version: "1.0.0" });
  const register = (tool: FlawiuszTool, readOnly: boolean) => server.registerTool(tool.name, {
    description: tool.description,
    inputSchema: tool.input,
    annotations: { readOnlyHint: readOnly, destructiveHint: false, openWorldHint: false },
  }, async (args) => {
    const result = await runDefinedTool(tool, args, { actor, chosenProjectId: undefined, client: "mcp" });
    return result.ok
      ? { content: [{ type: "text", text: JSON.stringify(result.value) }] }
      : { content: [{ type: "text", text: result.error }], isError: true };
  });
  for (const tool of mcpTools()) register(tool, true);
  if (actor.scopes.includes("MCP_WRITE")) for (const tool of mcpWriteTools()) register(tool, false);
  return server;
}
