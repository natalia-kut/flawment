import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Actor } from "@/lib/rbac";
import { flawiuszTools, runTool } from "@/lib/flawiusz/tools/tool-list";

/**
 * The Flawiusz tools that MCP clients may call: read-only, and none that draws
 * buttons or cards in the chat (`show`). A tool reaches MCP only by being named
 * here, never by being added to Flawiusz.
 */
export const mcpToolNames = [
  "get_current_date", "list_projects", "get_project", "list_tasks", "get_task",
  "get_template_format", "list_templates", "render_document",
] as const;

export function mcpTools() {
  return mcpToolNames.map((name) => {
    const tool = flawiuszTools.find((candidate) => candidate.name === name);
    if (!tool) throw new Error(`MCP tool ${name} is not a Flawiusz tool.`);
    return tool;
  });
}

/** A server for one request, acting as the person the access token belongs to. */
export function createMcpServer(actor: Actor) {
  const server = new McpServer({ name: "flawment", version: "1.0.0" });
  for (const tool of mcpTools()) {
    server.registerTool(tool.name, {
      description: tool.description,
      inputSchema: tool.input,
      annotations: { readOnlyHint: true, openWorldHint: false },
    }, async (args) => {
      const result = await runTool(tool.name, args, { actor, chosenProjectId: undefined, client: "mcp" });
      return result.ok
        ? { content: [{ type: "text", text: JSON.stringify(result.value) }] }
        : { content: [{ type: "text", text: result.error }], isError: true };
    });
  }
  return server;
}
