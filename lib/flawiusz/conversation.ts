import type { ConversationMessage } from "./agent";

// What the chat route accepts from the browser.

const limits = { messages: 40, characters: 4000 };

export function parseConversation(body: unknown): ConversationMessage[] | null {
  if (typeof body !== "object" || body === null || !Array.isArray((body as { messages?: unknown }).messages)) {
    return null;
  }
  const messages = (body as { messages: unknown[] }).messages.slice(-limits.messages);
  const conversation: ConversationMessage[] = [];
  for (const message of messages) {
    if (typeof message !== "object" || message === null) return null;
    const { role, content } = message as Record<string, unknown>;
    if ((role !== "user" && role !== "assistant") || typeof content !== "string") return null;
    conversation.push({ role, content: content.slice(0, limits.characters) });
  }
  return conversation.at(-1)?.role === "user" ? conversation : null;
}

// The project picked with Flawiusz's buttons: a project id or null for all projects.
export function parseChosenProject(body: unknown): number | null | undefined {
  if (typeof body !== "object" || body === null || !("chosenProjectId" in body)) return undefined;
  const value = (body as { chosenProjectId: unknown }).chosenProjectId;
  return value === null || (typeof value === "number" && Number.isInteger(value)) ? value : undefined;
}
