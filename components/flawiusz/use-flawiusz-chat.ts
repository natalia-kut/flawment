"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { saveTemplate } from "@/lib/documents/actions";
import { templateGoneMessage } from "@/lib/documents/template-schema";
import { applyProjectPlan } from "@/lib/flawiusz/project-plan-action";
import type { EmailDraft } from "@/lib/flawiusz/email";
import type { Removal } from "@/lib/flawiusz/removal";
import { confirmRemoval as applyRemoval } from "@/lib/flawiusz/removal-action";
import type { TaskDeletion } from "@/lib/flawiusz/task-deletion";
import { deleteChatTasks } from "@/lib/flawiusz/task-deletion-action";
import { sendChatEmail } from "@/lib/flawiusz/email-action";
import type { ProjectPlanProposal } from "@/lib/flawiusz/project-plan-schema";
import type { AgentEvent } from "@/lib/flawiusz/agent";
import { busyPhrases, unavailableMessage } from "@/lib/flawiusz/phrases";
import { interruptedNote, mayHaveSaved } from "@/lib/flawiusz/interrupted";
import { suggestionNote } from "@/lib/flawiusz/suggestion";
import type { ChoiceQuestion, ProjectChoice, ReadyDocument, TemplateProposal } from "@/lib/flawiusz/tools/tool-list";
import { blockDetail, blockLabels } from "./labels";

// Shown when the user stops Flawiusz before it wrote anything; never sent back to the model.
const stoppedText = "*The request was interrupted*";

type SavedTemplate = { id: string; name: string };

// gone: the template it would change was deleted meanwhile, so it can only be saved as a new one.
export type ChatProposal = TemplateProposal & { savedId?: string; saving?: boolean; error?: string; gone?: boolean };
export type ChatProjectPlan = ProjectPlanProposal & { savedId?: number; saving?: boolean; error?: string };
// sent: how many people it reached; failed: who it did not, and can be tried again.
export type ChatEmailDraft = EmailDraft & { sending?: boolean; sent?: number; failed?: number[]; error?: string };

// deleted: the ids already gone; the rest can be tried again.
export type ChatTaskDeletion = TaskDeletion & { deleting?: boolean; deleted?: number[]; error?: string };

export type ChatRemoval = Removal & { saving?: boolean; done?: boolean; error?: string };

type Message = {
  id: number;
  role: "user" | "assistant";
  content: string;
  templates: SavedTemplate[];
  proposals: ChatProposal[];
  projectPlans?: ChatProjectPlan[];
  emailDrafts?: ChatEmailDraft[];
  taskDeletions?: ChatTaskDeletion[];
  removals?: ChatRemoval[];
  documents?: ReadyDocument[];
  // The message Flawiusz offers to send next.
  suggestion?: string;
  // What the tools did, with ids: for the model, not shown.
  notes?: string[];
  // A question asked with answers to click.
  choice?: ChoiceQuestion;
  toolActivity?: { name: string; label?: string; ok: boolean; changed?: boolean }[];
  // A change was being saved when the reply was last heard from.
  saving?: boolean;
  // Projects offered as buttons when Flawiusz asks which project a template is for.
  projectChoices: ProjectChoice[];
  // On a user message sent with one of those buttons: the project id, or null for all projects.
  chosenProjectId?: number | null;
  error?: string;
};

// Saved templates and proposals are not part of the visible text, so remind the
// model of them on later turns (it needs the id or the sections to change them).
function historyContent(message: Message) {
  const notes = message.templates.map((template) => `\n[Saved template "${template.name}" (${template.id})]`);
  if (message.chosenProjectId !== undefined) notes.push(`\n[Chose project_id ${message.chosenProjectId}]`);
  if (message.projectChoices.length > 0) {
    const choices = message.projectChoices.map((project) => `"${project.name}" = project_id ${project.id}`);
    notes.push(`\n[Showed project buttons: ${choices.join("; ")}; "All my projects" = project_id null]`);
  }
  for (const proposal of message.proposals) {
    if (proposal.savedId) {
      notes.push(`\n[Saved template "${proposal.name}" (${proposal.savedId})]`);
      continue;
    }
    const sections = proposal.blocks.map((block, index) => `${index + 1}. ${blockLabels[block.type]}: ${blockDetail(block)}`);
    const target = proposal.templateId ? ` replacing ${proposal.templateId}` : "";
    const scope = proposal.projectId === null ? "all projects" : `project ${proposal.projectId}`;
    notes.push(`\n[Proposed template "${proposal.name}"${target} for ${scope}, not saved yet. Sections: ${sections.join("; ")}]`);
  }
  for (const draft of message.projectPlans ?? []) {
    if (draft.savedId) notes.push(`\n[Created project "${draft.plan.name}" (${draft.savedId})]`);
    else notes.push(`\n[Draft project plan for review: ${JSON.stringify(draft.plan)}]`);
  }
  for (const note of message.notes ?? []) notes.push(`\n[${note}]`);
  for (const { tasks, deleted = [] } of message.taskDeletions ?? []) {
    notes.push(`\n[Delete card: ${tasks.map((task) => `"${task.title}" (task_id ${task.id}) ${deleted.includes(task.id) ? "deleted" : "not deleted"}`).join("; ")}]`);
  }
  for (const { kind, id, name, project, done } of message.removals ?? []) {
    notes.push(`\n[Card to ${kind === "stage" ? `delete stage "${name}" (stage_id ${id})` : `remove "${name}" (user_id ${id})`} in project_id ${project.id}: ${done ? "confirmed, done" : "not confirmed"}]`);
  }
  if (message.choice) notes.push(`
[Asked "${message.choice.question}" with answers: ${message.choice.options.join("; ")}]`);
  for (const draft of message.emailDrafts ?? []) {
    const people = draft.to.map((person) => `${person.name} (${person.id})`).join(", ");
    notes.push(draft.sent
      ? `
[Sent email "${draft.subject}" to ${people}${draft.failed?.length ? `; it did not reach ${draft.failed.join(", ")}` : ""}]`
      : `
[Email draft to ${people}, not sent yet. Subject: ${draft.subject}. Body: ${draft.body}]`);
  }
  if (message.saving || (failed(message) && mayHaveSaved(message))) notes.push(`\n[${interruptedNote(message)}]`);
  // Kept in the history, or the model would stop offering one after its first replies.
  const text = message.content === stoppedText ? "" : message.content;
  const content = message.suggestion ? text + suggestionNote(message.suggestion) : text;
  // Notes first: if a long reply is cut, the ids the model needs stay.
  return notes.length ? `${notes.join("").trimStart()}

${content}` : content;
}

// What sessionStorage keeps. A reply that was still coming when the page went away
// is marked as interrupted, so it can be tried again; nothing is left half-saved.
function readConversation(key: string): Message[] {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? "null") as { messages: Message[]; answering: boolean } | null;
    if (!saved || !Array.isArray(saved.messages)) return [];
    return saved.messages.map((message, index) => ({
      ...message,
      proposals: message.proposals.map((proposal) => ({ ...proposal, saving: false })),
      projectPlans: message.projectPlans?.map((plan) => ({ ...plan, saving: false })),
      emailDrafts: message.emailDrafts?.map((draft) => ({ ...draft, sending: false })),
      taskDeletions: message.taskDeletions?.map((deletion) => ({ ...deletion, deleting: false })),
      removals: message.removals?.map((removal) => ({ ...removal, saving: false })),
      ...(saved.answering && index === saved.messages.length - 1 && message.role === "assistant" && !message.error
        ? { content: message.content || stoppedText }
        : {}),
    }));
  } catch {
    return [];
  }
}

const noSubscription = () => () => {};

// A reply that ended in an error or was stopped before it said anything.
function failed(message: Message) {
  return Boolean(message.error) || message.content === stoppedText;
}

// One conversation shared by the dashboard and the side panel, so a chat started
// on the dashboard continues on every other page.
export function useFlawiuszChat(userId: number) {
  const router = useRouter();
  const [messages, setMessages] = useState<Message[]>([]);
  // The current step while Flawiusz is working; null when idle.
  const [status, setStatus] = useState<string | null>(null);
  const nextId = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const pendingPlans = useRef(new Set<string>());

  const busy = status !== null;

  // The conversation outlives a reload in this tab, for this user only.
  // Restored on the first render after hydration (the server has no storage), while rendering.
  const storageKey = `flawiusz-chat:${userId}`;
  const hydrated = useSyncExternalStore(noSubscription, () => true, () => false);
  const [restoredKey, setRestoredKey] = useState<string | null>(null);
  if (hydrated && restoredKey !== storageKey) {
    setRestoredKey(storageKey);
    const saved = readConversation(storageKey);
    setMessages(saved);
    nextId.current = saved.length ? Math.max(...saved.map((message) => message.id)) + 1 : 0;
  }
  useEffect(() => {
    if (restoredKey !== storageKey) return;
    try {
      if (messages.length) sessionStorage.setItem(storageKey, JSON.stringify({ messages, answering: busy }));
      else sessionStorage.removeItem(storageKey);
    } catch {
      // Storage full or blocked: the conversation just does not survive a reload.
    }
  }, [messages, busy, storageKey, restoredKey]);

  function send(text: string, chosenProjectId?: number | null) {
    return ask(messages, text, chosenProjectId);
  }

  // Sends the last question again in place of its failed or stopped reply. Not once that reply
  // may have changed something: asking again would, for example, add the same task twice.
  function retry() {
    const [question, reply] = messages.slice(-2);
    if (busy || question?.role !== "user" || !reply || !failed(reply) || mayHaveSaved(reply)) return;
    const earlier = messages.slice(0, -2);
    setMessages(earlier);
    return ask(earlier, question.content, question.chosenProjectId);
  }

  async function ask(messages: Message[], text: string, chosenProjectId?: number | null) {
    const prompt = text.trim();
    if (!prompt || busy) return;

    const question: Message = {
      id: nextId.current++,
      role: "user",
      content: prompt,
      templates: [],
      proposals: [],
      projectChoices: [],
      chosenProjectId,
    };
    // The latest pick, so Flawiusz does not have to work it out from the text.
    // A saved template ends it, so the next template gets its own question.
    let chosen: number | null | undefined;
    for (const message of [...messages, question].reverse()) {
      if (message.templates.length > 0 || message.proposals.some((proposal) => proposal.savedId)) break;
      if (message.chosenProjectId !== undefined) {
        chosen = message.chosenProjectId;
        break;
      }
    }
    const reply: Message = { id: nextId.current++, role: "assistant", content: "", templates: [], proposals: [], projectChoices: [] };
    // Keep replies with templates even without text, so the model still knows about them.
    const keep = (message: Message) =>
      message.templates.length > 0 ||
      message.proposals.length > 0 ||
      Boolean(message.projectPlans?.length) ||
      Boolean(message.emailDrafts?.length) ||
      Boolean(message.taskDeletions?.length) ||
      Boolean(message.removals?.length) ||
      Boolean(message.notes?.length) ||
      mayHaveSaved(message) ||
      Boolean(message.choice) ||
      message.projectChoices.length > 0 ||
      (message.content && message.content !== stoppedText && !message.error);
    const history = [...messages.filter(keep), question].map(
      (message) => ({ role: message.role, content: historyContent(message) }),
    );
    const update = (change: (message: Message) => Message) =>
      setMessages((current) => current.map((message) => (message.id === reply.id ? change(message) : message)));

    setMessages((current) => [...current, question, reply]);
    setStatus(busyPhrases[0]);
    const controller = new AbortController();
    abortRef.current = controller;

    const handle = (event: AgentEvent) => {
      switch (event.type) {
        case "status":
          setStatus(event.label);
          if (event.saving) update((message) => ({ ...message, saving: true }));
          break;
        case "text":
          update((message) => ({ ...message, content: event.replace ? event.text : message.content + event.text }));
          break;
        case "template":
          update((message) => ({ ...message, templates: [...message.templates, { id: event.id, name: event.name }] }));
          router.refresh();
          break;
        case "workspace-updated":
          router.refresh();
          break;
        case "tool-activity":
          update((message) => ({
            ...message, saving: false,
            toolActivity: [...(message.toolActivity ?? []), { name: event.name, label: event.label, ok: event.ok, changed: event.changed }],
          }));
          break;
        case "projects":
          update((message) => ({ ...message, projectChoices: event.projects }));
          break;
        case "proposal":
          update((message) => ({ ...message, proposals: [...message.proposals, event.proposal] }));
          break;
        case "project-plan":
          update((message) => ({ ...message, projectPlans: [...(message.projectPlans ?? []), event.proposal] }));
          break;
        case "choices":
          update((message) => ({ ...message, choice: event.choice }));
          break;
        case "email-draft":
          update((message) => ({ ...message, emailDrafts: [...(message.emailDrafts ?? []), event.draft] }));
          break;
        case "task-deletion":
          update((message) => ({ ...message, taskDeletions: [...(message.taskDeletions ?? []), event.deletion] }));
          break;
        case "removal":
          update((message) => ({ ...message, removals: [...(message.removals ?? []), event.removal] }));
          break;
        case "document":
          update((message) => ({ ...message, documents: [...(message.documents ?? []), event.document] }));
          break;
        case "note":
          update((message) => ({ ...message, notes: [...(message.notes ?? []), event.text] }));
          break;
        case "suggestion":
          update((message) => ({ ...message, suggestion: event.text }));
          break;
        case "error":
          update((message) => ({ ...message, error: event.message }));
          break;
      }
    };

    try {
      const response = await fetch("/api/flawiusz", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: history, chosenProjectId: chosen }),
        signal: controller.signal,
      });
      if (response.status === 401) {
        router.push("/login");
        return;
      }
      if (!response.ok || !response.body) throw new Error(`Chat request failed with ${response.status}`);

      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) if (line.trim()) handle(JSON.parse(line) as AgentEvent);
      }
    } catch {
      update((message) =>
        controller.signal.aborted
          ? { ...message, content: message.content || stoppedText }
          : { ...message, error: unavailableMessage },
      );
    } finally {
      abortRef.current = null;
      setStatus(null);
    }
  }

  // Saved straight from the card, without asking the model again. asNew: when the
  // template it would change was deleted meanwhile.
  async function saveProposal(messageId: number, index: number, asNew = false) {
    const found = messages.find((message) => message.id === messageId)?.proposals[index];
    if (!found || found.saving || found.savedId) return;
    const proposal = asNew ? { ...found, templateId: null, gone: false } : found;

    const change = (patch: Partial<ChatProposal>) =>
      setMessages((current) =>
        current.map((message) =>
          message.id === messageId
            ? { ...message, proposals: message.proposals.map((item, i) => (i === index ? { ...item, ...patch } : item)) }
            : message,
        ),
      );

    change({ saving: true, error: undefined, ...(asNew ? { templateId: null, gone: false } : {}) });
    try {
      const result = await saveTemplate(proposal.templateId, proposal, proposal.projectId);
      if (!result.ok) {
        change({ saving: false, error: result.error, gone: result.error === templateGoneMessage });
        return;
      }
      change({ saving: false, savedId: result.value.id });
      router.refresh();
    } catch {
      change({ saving: false, error: "The template could not be saved. Try again." });
    }
  }

  function stop() {
    abortRef.current?.abort();
  }

  async function createProject(messageId: number, index: number) {
    const draft = messages.find((message) => message.id === messageId)?.projectPlans?.[index];
    const key = `${messageId}:${index}`;
    if (!draft || draft.savedId || pendingPlans.current.has(key)) return;
    pendingPlans.current.add(key);
    const change = (patch: Partial<ChatProjectPlan>) => setMessages((current) => current.map((message) =>
      message.id === messageId ? {
        ...message,
        projectPlans: message.projectPlans?.map((item, position) => position === index ? { ...item, ...patch } : item),
      } : message,
    ));
    change({ saving: true, error: undefined });
    try {
      const result = await applyProjectPlan(draft.plan);
      if (result.ok) {
        change({ saving: false, savedId: result.project.id });
        router.refresh();
      } else change({ saving: false, error: result.error });
    } catch {
      change({ saving: false, error: "The project could not be created. Try again." });
    } finally {
      pendingPlans.current.delete(key);
    }
  }

  function editProjectPlan(messageId: number, index: number, edit: ProjectPlanProposal) {
    if (pendingPlans.current.has(`${messageId}:${index}`)) return;
    setMessages((current) => current.map((message) => message.id === messageId ? {
      ...message,
      projectPlans: message.projectPlans?.map((draft, position) =>
        position === index && !draft.savedId ? { ...edit } : draft),
    } : message));
  }

  // Edited in place on the card; once it went to someone, the rest get the same text.
  function editEmail(messageId: number, index: number, edit: Partial<Pick<EmailDraft, "subject" | "body">>) {
    if (pendingPlans.current.has(`email:${messageId}:${index}`)) return;
    setMessages((current) => current.map((message) => message.id === messageId ? {
      ...message,
      emailDrafts: message.emailDrafts?.map((draft, position) => position === index && !draft.sent ? { ...draft, ...edit } : draft),
    } : message));
  }

  // Only here do tasks go: when the user clicks Delete on the card.
  async function deleteTasks(messageId: number, index: number) {
    const card = messages.find((message) => message.id === messageId)?.taskDeletions?.[index];
    const key = `delete:${messageId}:${index}`;
    const left = card?.tasks.filter((task) => !card.deleted?.includes(task.id)) ?? [];
    if (left.length === 0 || pendingPlans.current.has(key)) return;
    pendingPlans.current.add(key);
    const change = (patch: (card: ChatTaskDeletion) => Partial<ChatTaskDeletion>) => setMessages((current) => current.map((message) =>
      message.id === messageId ? {
        ...message,
        taskDeletions: message.taskDeletions?.map((item, position) => position === index ? { ...item, ...patch(item) } : item),
      } : message,
    ));
    change(() => ({ deleting: true, error: undefined }));
    try {
      const result = await deleteChatTasks(left.map((task) => ({ id: task.id, project_id: task.project.id })));
      if (result.ok) {
        change((item) => ({ deleting: false, deleted: [...(item.deleted ?? []), ...result.deleted], error: result.error }));
        router.refresh();
      } else change(() => ({ deleting: false, error: result.error }));
    } catch {
      change(() => ({ deleting: false, error: "The tasks could not be deleted. Try again." }));
    } finally {
      pendingPlans.current.delete(key);
    }
  }

  // Only here does a stage or a member go: when the user confirms on the card.
  async function confirmRemoval(messageId: number, index: number) {
    const removal = messages.find((message) => message.id === messageId)?.removals?.[index];
    const key = `remove:${messageId}:${index}`;
    if (!removal || removal.done || pendingPlans.current.has(key)) return;
    pendingPlans.current.add(key);
    const change = (patch: Partial<ChatRemoval>) => setMessages((current) => current.map((message) =>
      message.id === messageId ? {
        ...message,
        removals: message.removals?.map((item, position) => position === index ? { ...item, ...patch } : item),
      } : message,
    ));
    change({ saving: true, error: undefined });
    try {
      const result = await applyRemoval({ kind: removal.kind, id: removal.id, projectId: removal.project.id });
      change(result.ok ? { saving: false, done: true } : { saving: false, error: result.error });
      if (result.ok) router.refresh();
    } catch {
      change({ saving: false, error: "Something went wrong. Try again." });
    } finally {
      pendingPlans.current.delete(key);
    }
  }

  // Only here does an email leave: when the user clicks Send on the draft.
  async function sendEmail(messageId: number, index: number) {
    const draft = messages.find((message) => message.id === messageId)?.emailDrafts?.[index];
    const key = `email:${messageId}:${index}`;
    if (!draft || pendingPlans.current.has(key)) return;
    // After a partial failure, only the people it did not reach.
    const recipients = draft.failed?.length ? draft.failed : draft.sent ? [] : draft.to.map((person) => person.id);
    if (recipients.length === 0) return;
    pendingPlans.current.add(key);
    const change = (patch: (draft: ChatEmailDraft) => Partial<ChatEmailDraft>) => setMessages((current) => current.map((message) =>
      message.id === messageId ? {
        ...message,
        emailDrafts: message.emailDrafts?.map((item, position) => position === index ? { ...item, ...patch(item) } : item),
      } : message,
    ));
    change(() => ({ sending: true, error: undefined }));
    try {
      const result = await sendChatEmail(recipients, draft.subject, draft.body);
      if (!result.ok) change(() => ({ sending: false, error: result.error }));
      else change((item) => ({
        sending: false, sent: (item.sent ?? 0) + result.sent, failed: result.failed,
        error: result.failed.length ? "The email did not reach everyone. Try again to send it to the rest." : undefined,
      }));
    } catch {
      change(() => ({ sending: false, error: "The email could not be sent. Try again." }));
    } finally {
      pendingPlans.current.delete(key);
    }
  }

  function reset() {
    stop();
    setMessages([]);
  }

  const last = messages.at(-1);
  const unfinished = !busy && last !== undefined && last.role === "assistant" && failed(last);
  const canRetry = unfinished && !mayHaveSaved(last);
  // Shown instead of Try again: part of the request may already be done.
  const partlyDone = unfinished && mayHaveSaved(last);

  const suggestion = !busy && last?.role === "assistant" && !last.error ? last.suggestion : undefined;

  return { messages, status, busy, canRetry, partlyDone, suggestion, send, retry, saveProposal, createProject, editProjectPlan, editEmail, sendEmail, deleteTasks, confirmRemoval, stop, reset };
}

export type FlawiuszChat = ReturnType<typeof useFlawiuszChat>;
