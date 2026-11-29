import type { ApiScope } from "@/src/generated/prisma/enums";

// Shared by the token service and the profile form, so the form needs no server code.

export const MAX_TOKENS = 10;
export const MAX_TOKEN_NAME = 60;
export const TOKEN_LIFETIMES = [30, 90, 365] as const;
export const scopeLabels: Record<ApiScope, string> = {
  MCP_READ: "AI assistants (MCP): read projects, tasks and the team",
  CALENDAR: "Calendar feed: your deadlines, project ends and time off",
};

export const calendarFeedUrl = (origin: string, token: string) => `${origin}/api/calendar/${token}.ics`;
export const mcpUrl = (origin: string) => `${origin}/api/mcp`;
export const claudeCodeCommand = (origin: string, token: string) =>
  `claude mcp add --transport http flawment ${mcpUrl(origin)} --header "Authorization: Bearer ${token}"`;

export type ApiTokenSummary = {
  id: number; name: string; prefix: string; scopes: ApiScope[];
  expiresAt: string; lastUsedAt: string | null; createdAt: string;
};
