import type { ApiScope } from "@/src/generated/prisma/enums";

// Shared by the token service and the profile form, so the form needs no server code.

export const MAX_TOKENS = 10;
export const MAX_TOKEN_NAME = 60;
export const TOKEN_LIFETIMES = [30, 90, 365] as const;
export const scopeLabels: Record<ApiScope, string> = {
  MCP_READ: "AI assistants (MCP): read projects, tasks and documents",
  MCP_WRITE: "AI assistants (MCP): read, and also add tasks, change statuses, comment and save templates",
  CALENDAR: "Calendar feed: your deadlines, project ends and time off",
};

export const calendarFeedUrl = (origin: string, token: string) => `${origin}/api/calendar/${token}.ics`;
/** How a token's uses read in the list. */
export const scopeShortLabels: Record<ApiScope, string> = { MCP_READ: "MCP, read", MCP_WRITE: "MCP, read and write", CALENDAR: "Calendar" };
export const mcpUrl = (origin: string) => `${origin}/api/mcp`;
export const claudeCodeCommand = (origin: string, token: string) =>
  `claude mcp add --transport http flawment ${mcpUrl(origin)} --header "Authorization: Bearer ${token}"`;

export type ApiTokenSummary = {
  id: number; name: string; prefix: string; scopes: ApiScope[];
  expiresAt: string; lastUsedAt: string | null; createdAt: string;
};
