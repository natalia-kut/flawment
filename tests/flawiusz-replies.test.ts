import assert from "node:assert/strict";
import test from "node:test";
import { hasStrayCharacters, withoutIds } from "../lib/flawiusz/clean-text";
import { interruptedNote, mayHaveSaved } from "../lib/flawiusz/interrupted";
import { conversationLanguage, messageLanguage } from "../lib/flawiusz/language";
import { isAnsweredFor } from "../lib/tasks/board";

test("a reply that may have changed something is not safe to ask for again", () => {
  assert.equal(mayHaveSaved({}), false);
  assert.equal(mayHaveSaved({ toolActivity: [{ name: "list_tasks" }] }), false);
  assert.equal(mayHaveSaved({ saving: true }), true);
  const saved = { toolActivity: [{ name: "list_tasks", label: "Looking up tasks" }, { name: "create_task", label: "Adding the task", changed: true }] };
  assert.equal(mayHaveSaved(saved), true);
  assert.match(interruptedNote(saved), /Already saved, do not do it again: Adding the task\.$/);
  assert.match(interruptedNote({ saving: true }), /may have been saved too/);
});

test("the language comes from the user's words, not from names and titles", () => {
  assert.equal(messageLanguage("Write an email to Zofia Wiśniewska about the icons"), "English");
  assert.equal(messageLanguage("Add vacation for me from 10 to 12 February"), "English");
  assert.equal(messageLanguage("Create a template for a risk report"), "English");
  assert.equal(messageLanguage("Przesuń termin zadania Redirects from the old site na przyszłą środę"), "Polish");
  assert.equal(messageLanguage('Dodaj zadanie "Write the report for the client"'), "Polish");
  assert.equal(messageLanguage("Usuń zadanie Testy QA"), "Polish");
  assert.equal(messageLanguage("QA Rezerwacja sal"), null);
});

test("a clicked project name keeps the language of the conversation", () => {
  const conversation = [
    { role: "user" as const, content: "Create a template for a risk report" },
    { role: "assistant" as const, content: "Which project?" },
    { role: "user" as const, content: "[Chose project_id 7]\n\nAplikacja do rezerwacji" },
  ];
  assert.equal(conversationLanguage(conversation), "English");
  assert.equal(conversationLanguage([{ role: "user", content: "Danke" }]), null);
});

test("ids and stray characters are caught", () => {
  assert.equal(withoutIds("**Redirects** (task_id 404) is late"), "**Redirects** is late");
  assert.equal(withoutIds("[Redirects](/?task=404) (due 9 Dec)"), "[Redirects](/?task=404) (due 9 Dec)");
  assert.equal(hasStrayCharacters("testy探索wczesne", ["Zaplanuj projekt"]), true);
  assert.equal(hasStrayCharacters("探索", ["Add the task 探索"]), false);
  assert.equal(hasStrayCharacters("zażółć", []), false);
});

test("a person answers for their own tasks and those in projects they manage", () => {
  const managed = new Set([1]);
  assert.equal(isAnsweredFor({ assignedTo: 5, projectId: 1 }, 7, managed), true);
  assert.equal(isAnsweredFor({ assignedTo: 7, projectId: 2 }, 7, managed), true);
  assert.equal(isAnsweredFor({ assignedTo: 5, projectId: 2 }, 7, managed), false);
});
