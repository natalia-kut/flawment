import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Actor } from "@/lib/rbac";
import type { ApiScope } from "@/src/generated/prisma/enums";
import type { FlawiuszTool } from "@/lib/flawiusz/tools/define";
import { flawiuszTools, runDefinedTool } from "@/lib/flawiusz/tools/tool-list";
import { deleteOneStage, deleteOneTask, removeOneMember, sendEmail } from "./confirmed-tools";

/**
 * The Flawiusz tools that every MCP client may call: read-only, and none that
 * draws buttons or cards in the chat (`show`). A tool reaches MCP only by being
 * named here or in the write list below, never by being added to Flawiusz.
 */
export const mcpToolNames = [
  "get_current_date", "get_current_user", "list_projects", "get_project", "get_project_health", "list_tasks", "get_task", "list_comments", "count_tasks",
  "summarize_week", "find_people", "list_absences", "list_notifications", "find_planning_candidates",
  "get_template_format", "list_templates", "render_document",
] as const;

// Only for tokens with MCP_WRITE. Their chat cards (`show`) are never drawn here: MCP only runs them.
// Sending email, deleting tasks and stages, and removing members have tools of their own: see confirmed-tools.ts.
const mcpFlawiuszWriteNames = [
  "create_task", "update_task", "update_task_status", "add_comment",
  "create_stage", "update_stage", "update_project", "add_project_member",
  "add_time_off", "remove_time_off", "save_template",
] as const;

// save_template replaces a saved template when given its id, without checking for edits made meanwhile.
const destructiveNames = new Set<string>(["save_template", "remove_time_off", "delete_task", "delete_stage", "remove_project_member", "send_email"]);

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
  return [...mcpFlawiuszWriteNames.map(flawiuszTool), sendEmail, deleteOneTask, deleteOneStage, removeOneMember];
}

/** A server for one request, acting as the person the access token belongs to, with what the token allows. */
export function createMcpServer(actor: Actor & { scopes: ApiScope[] }) {
  const server = new McpServer({ name: "flawment", version: "1.0.0" });
  const register = (tool: FlawiuszTool, readOnly: boolean) => server.registerTool(tool.name, {
    description: tool.description,
    inputSchema: tool.input,
    annotations: { readOnlyHint: readOnly, destructiveHint: destructiveNames.has(tool.name), openWorldHint: tool.name === "send_email" },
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
