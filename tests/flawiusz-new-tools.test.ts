import test from "node:test";
import assert from "node:assert/strict";
import { chatEmail, emailDraftInput } from "../lib/flawiusz/email";
import { calendarText } from "../lib/flawiusz/turn-context";
import { runTool } from "../lib/flawiusz/tools/tool-list";
import { calendarWeek } from "../lib/flawiusz/tools/workspace";

test("weeks run Monday to Sunday, this one and the one before", () => {
  assert.deepEqual(calendarWeek("this", "2026-12-14"), { from: "2026-12-14", to: "2026-12-20" });
  assert.deepEqual(calendarWeek("this", "2026-12-20"), { from: "2026-12-14", to: "2026-12-20" });
  assert.deepEqual(calendarWeek("last", "2026-12-16"), { from: "2026-12-07", to: "2026-12-13" });
});

test("the calendar names each day, so next Friday is not worked out by the model", () => {
  const lines = calendarText("2026-12-15").split("\n");
  assert.equal(lines[0], "Today is Tuesday, 2026-12-15. Tomorrow is Wednesday, 2026-12-16; no other day is tomorrow.");
  assert.match(lines[1], /^Last week: Mon 2026-12-07, .*Sun 2026-12-13$/);
  assert.match(lines[2], /^This week: Mon 2026-12-14, .*Sun 2026-12-20$/);
  assert.match(lines[3], /^Next week: .*Fri 2026-12-25/);
  // On a Sunday the week is still the one that began on Monday.
  assert.match(calendarText("2026-12-20"), /This week: Mon 2026-12-14/);
});

test("a chat email escapes the text, says who sent it, and answers go to them", () => {
  const mail = chatEmail("ola@example.test", { name: "Natalia K", email: "nat@example.test" }, { subject: "Hi", body: "<b>Hello</b>\nline\n\nnext" });
  assert.equal(mail.replyTo, "nat@example.test");
  assert.match(mail.html, /&lt;b&gt;Hello&lt;\/b&gt;<br>line<\/p>\n<p>next/);
  assert.match(mail.text, /Sent by Natalia K from Flawment/);
  assert.equal(emailDraftInput.safeParse({ recipient_ids: [], subject: "Hi", body: "x" }).success, false);
  assert.equal(emailDraftInput.safeParse({ recipient_ids: Array.from({ length: 11 }, (_, i) => i + 1), subject: "Hi", body: "x" }).success, false);
});

test("ask_user offers distinct answers to click", async () => {
  const context = { chosenProjectId: undefined };
  const asked = await runTool("ask_user", { question: "Who?", options: ["Ola", "Adam", "Ola"] }, context);
  assert.deepEqual(asked, { ok: true, value: { question: "Who?", options: ["Ola", "Adam"], multiple: false } });
  assert.equal((await runTool("ask_user", { question: "Who?", options: ["Ola", "Ola"] }, context)).ok, false);
});
