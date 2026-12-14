import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { bearerToken, userFromToken } from "@/lib/auth/api-tokens";
import { createMcpServer } from "@/lib/mcp/server";

/**
 * Flawment for MCP clients (Claude, Cursor, VS Code), with a personal access
 * token for AI assistants: `Authorization: Bearer flw_…`. It reads with MCP_READ
 * and can also make changes with MCP_WRITE. Stateless: a
 * serverless function keeps nothing between calls, so each request gets its own
 * server, acting as the token's owner.
 */
export async function POST(request: Request) {
  const user = await userFromToken(bearerToken(request), "MCP_READ");
  if (!user) {
    return Response.json(
      { jsonrpc: "2.0", error: { code: -32001, message: "Use an access token for AI assistants (My profile → Sign-in & security)." }, id: null },
      { status: 401, headers: { "www-authenticate": 'Bearer realm="flawment"' } },
    );
  }
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await createMcpServer(user).connect(transport);
  return transport.handleRequest(request);
}

// No sessions, so no stream to open (GET) or session to end (DELETE).
function notAllowed() {
  return Response.json(
    { jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null },
    { status: 405, headers: { allow: "POST" } },
  );
}
export { notAllowed as GET, notAllowed as DELETE };
