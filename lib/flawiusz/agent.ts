import { z } from "zod";
import { llmConfig, streamCompletion, type ChatMessage, type ToolSpec } from "./llm";
import { emptyReplyMessage, notSetUpMessage, randomBusyPhrase, stuckMessage } from "./phrases";
import { systemPrompt } from "./prompt";
import type { EmailDraft } from "./email";
import type { Removal } from "./removal";
import type { TaskDeletion } from "./task-deletion";
import { hasStrayCharacters } from "./clean-text";
import { conversationLanguage } from "./language";
import { allowedSuggestion, splitSuggestion, suggestionReminder } from "./suggestion";
import { turnContext } from "./turn-context";
import type { ChoiceQuestion } from "./tools/ask";
import type { ProjectPlanProposal } from "./project-plan-schema";
import { flawiuszTools, runTool, type ProjectChoice, type ReadyDocument, type TemplateProposal, type ToolContext } from "./tools/tool-list";

// The chat loop: ask the model, run the tools it calls, feed the results back,
// and stream visible text to the browser as it arrives.

export type ConversationMessage = { role: "user" | "assistant"; content: string };

export type AgentEvent =
  // saving: a change is about to be made, so a reply cut off now may have made it.
  | { type: "status"; label: string; saving?: true }
  // replace: what Flawiusz wrote before looking something up gives way to the answer itself.
  | { type: "text"; text: string; replace?: true }
  | { type: "template"; id: string; name: string }
  | { type: "proposal"; proposal: TemplateProposal }
  | { type: "projects"; projects: ProjectChoice[] }
  | { type: "project-plan"; proposal: ProjectPlanProposal }
  | { type: "email-draft"; draft: EmailDraft }
  | { type: "choices"; choice: ChoiceQuestion }
  | { type: "task-deletion"; deletion: TaskDeletion }
  | { type: "removal"; removal: Removal }
  | { type: "document"; document: ReadyDocument }
  | { type: "note"; text: string }
  // What the user may want to send next, offered in the message box.
  | { type: "suggestion"; text: string }
  | { type: "workspace-updated" }
  | { type: "tool-activity"; name: string; label: string; ok: boolean; changed?: true }
  | { type: "error"; message: string };

// Failsafes: end the turn if the model keeps repeating the same tool call, or
// keeps calling tools far beyond what any request needs.
const maxIdenticalCalls = 3;
const maxSteps = 50;

const toolSpecs: ToolSpec[] = flawiuszTools.map((tool) => ({
  type: "function",
  function: { name: tool.name, description: tool.description, parameters: z.toJSONSchema(tool.input) },
}));

const plainWords = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(" ") ?? "";
const sameMessage = (a: string, b: string) => plainWords(a) === plainWords(b);

export async function runFlawiusz(
  conversation: ConversationMessage[],
  emit: (event: AgentEvent) => void,
  signal: AbortSignal,
  context: ToolContext,
) {
  const config = llmConfig();
  if (!config) {
    console.error("Flawiusz is not configured: set LLM_BASE_URL, LLM_MODEL and LLM_API_KEY in .env.");
    emit({ type: "error", message: notSetUpMessage });
    return;
  }

  // After the constant part, so the provider can still reuse that from its cache.
  const system = context.actor ? `${systemPrompt}\n\n${await turnContext(context.actor)}` : systemPrompt;
  const messages: ChatMessage[] = [{ role: "system", content: system }, ...conversation];
  const latest = messages[messages.length - 1];
  if (latest.role === "user") messages[messages.length - 1] = { ...latest, content: latest.content + suggestionReminder(conversationLanguage(conversation)) };
  const callCounts = new Map<string, number>();
  const completedWrites = new Map<string, string>();
  let wroteText = false;
  // Text of a step that only looked things up or made changes: the answer after it says it again.
  let passing = false;
  let showedCard = false;

  for (let step = 1; ; step++) {
    if (step > maxSteps) {
      console.error(`Flawiusz stopped: more than ${maxSteps} model steps in one turn.`);
      emit({ type: "error", message: stuckMessage });
      return;
    }
    emit({ type: "status", label: randomBusyPhrase() });

    let startedStep = false;
    const output = splitSuggestion((text) => {
      const first = !startedStep;
      startedStep = true;
      if (first && passing) {
        passing = false;
        emit({ type: "text", text: text.trimStart(), replace: true });
        return;
      }
      // Separate text written before and after a card.
      if (first && wroteText) text = `\n\n${text}`;
      wroteText = true;
      emit({ type: "text", text });
    });
    const reply = await streamCompletion(config, messages, toolSpecs, output.push, signal);
    const suggestion = output.end();

    if (reply.toolCalls.length === 0) {
      // Otherwise the chat would end on a busy phrase with no answer.
      if (!wroteText && !showedCard) emit({ type: "error", message: emptyReplyMessage });
      // Models sometimes offer the message the user has just sent.
      else if (suggestion && !sameMessage(suggestion, latest.content) && allowedSuggestion(suggestion, showedCard)) emit({ type: "suggestion", text: suggestion });
      return;
    }
    messages.push({ role: "assistant", content: reply.content, reasoning: reply.reasoning, tool_calls: reply.toolCalls });
    let question: string | undefined;
    let endTurn = false;

    for (const call of reply.toolCalls) {
      if (signal.aborted) return;
      const signature = `${call.function.name}:${call.function.arguments}`;
      const count = (callCounts.get(signature) ?? 0) + 1;
      if (count > maxIdenticalCalls) {
        console.error(`Flawiusz stopped: ${call.function.name} called more than ${maxIdenticalCalls} times with the same arguments.`);
        emit({ type: "error", message: stuckMessage });
        return;
      }
      callCounts.set(signature, count);
      const completed = completedWrites.get(signature);
      if (completed !== undefined) {
        messages.push({ role: "tool", tool_call_id: call.id, content: completed });
        continue;
      }

      const tool = flawiuszTools.find((candidate) => candidate.name === call.function.name);
      emit({ type: "status", label: tool?.status ?? "Working…", ...(tool?.changesWorkspace ? { saving: true } : {}) });

      let args: unknown;
      try {
        args = JSON.parse(call.function.arguments);
      } catch {
        args = null;
      }
      const result =
        args === null
          ? { ok: false as const, error: "Arguments were not valid JSON. Try again." }
          : hasStrayCharacters(JSON.stringify(args), messages.filter(({ role }) => role !== "assistant").map(({ content }) => content))
          ? { ok: false as const, error: "Nothing was done: the text has stray Chinese, Japanese or Korean characters in it. Write it again without them." }
          : await runTool(call.function.name, args, context);

      if (tool) emit({ type: "tool-activity", name: tool.name, label: tool.status.replace(/…$/, ""), ok: result.ok, ...(result.ok && tool.changesWorkspace ? { changed: true } : {}) });
      let content = result.ok && typeof result.value === "string" ? result.value : JSON.stringify(result);
      if (result.ok && tool?.changesWorkspace) {
        completedWrites.set(signature, content);
        emit({ type: "workspace-updated" });
      }
      if (result.ok && tool?.note) emit({ type: "note", text: tool.note(result.value) });
      if (result.ok && tool?.show) {
        const outcome = tool.show(result.value, emit);
        showedCard = true;
        content = outcome.content ?? content;
        if (startedStep && outcome.content) content += " What you wrote before this stays visible: do not repeat it.";
        question ??= outcome.question;
        endTurn ||= Boolean(outcome.endTurn);
      }

      messages.push({ role: "tool", tool_call_id: call.id, content });
    }

    // Text that came with a card belongs to it and stays.
    if (startedStep) passing = !showedCard;
    if (endTurn) return;
    if (question) {
      if (!startedStep) emit({ type: "text", text: `${wroteText ? "\n\n" : ""}${question}` });
      return;
    }
  }
}
