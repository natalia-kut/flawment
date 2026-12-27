import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { runFlawiusz, type AgentEvent } from "../lib/flawiusz/agent";
import { ModelTimeoutError, streamCompletion } from "../lib/flawiusz/llm";
import { allowedSuggestion } from "../lib/flawiusz/suggestion";
import { emptyReplyMessage, notSetUpMessage, stuckMessage } from "../lib/flawiusz/phrases";
import { flawiuszTools } from "../lib/flawiusz/tools/tool-list";
import { mcpWriteTools } from "../lib/mcp/server";

type Delta = { content?: string; reasoning?: string; tool_calls?: unknown[] };
type RequestBody = { messages: { role: string; content: string; reasoning?: string }[]; tools: { function: { name: string } }[] };

const realFetch = globalThis.fetch;
let requests: RequestBody[];

function stubModel(next: (request: number) => Delta[]) {
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    requests.push(JSON.parse(String(init.body)) as RequestBody);
    const lines = next(requests.length - 1).map((delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n`);
    return new Response(`${lines.join("")}data: [DONE]\n`);
  }) as typeof fetch;
}

function dateCall(args = "{}") {
  return { index: 0, id: "call_1", function: { name: "get_current_date", arguments: args } };
}

async function run() {
  const events: AgentEvent[] = [];
  await runFlawiusz(
    [{ role: "user", content: "Hi" }],
    (event) => events.push(event),
    new AbortController().signal,
    { chosenProjectId: undefined },
  );
  return events;
}

beforeEach(() => {
  requests = [];
  process.env.LLM_BASE_URL = "http://model.test";
  process.env.LLM_MODEL = "test";
  process.env.LLM_API_KEY = "test";
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

test("sends reasoning back on tool-call turns and streams only the content", async () => {
  stubModel((request) =>
    request === 0
      ? [{ reasoning: "I need the date." }, { tool_calls: [dateCall()] }]
      : [{ reasoning: "Now answer." }, { content: "Done" }],
  );

  const events = await run();

  const assistant = requests[1].messages.find((message) => message.role === "assistant");
  assert.equal(assistant?.reasoning, "I need the date.");
  const text = events.flatMap((event) => (event.type === "text" ? [event.text] : []));
  assert.deepEqual(text, ["Done"]);
  assert.deepEqual(events.filter((event) => event.type === "tool-activity"), [
    { type: "tool-activity", name: "get_current_date", label: "Checking the calendar", ok: true },
  ]);
});

test("keeps the prompt prefix identical across many steps", async () => {
  const steps = 30;
  stubModel((request) =>
    request < steps ? [{ tool_calls: [dateCall(JSON.stringify({ step: request }))] }] : [{ content: "Done" }],
  );

  const events = await run();

  assert.equal(requests.length, steps + 1);
  for (const request of requests) {
    assert.deepEqual(request.tools, requests[0].tools);
    assert.deepEqual(request.messages[0], requests[0].messages[0]);
  }
  assert.ok(!events.some((event) => event.type === "error"));
});

test("says Flawiusz is not set up, rather than unavailable, without a model", async () => {
  delete process.env.LLM_API_KEY;
  stubModel(() => [{ content: "Hi" }]);

  const events = await run();

  assert.equal(requests.length, 0);
  assert.deepEqual(events, [{ type: "error", message: notSetUpMessage }]);
});

test("an error the provider sends inside the stream fails the turn instead of an empty answer", async () => {
  globalThis.fetch = (async () => new Response(
    `data: ${JSON.stringify({ error: { message: "Rate limit exceeded", code: 429 } })}

data: [DONE]
`,
  )) as unknown as typeof fetch;

  await assert.rejects(run(), /Rate limit exceeded/);
});

test("stops a turn that runs past fifty model steps", async () => {
  stubModel((request) => [{ tool_calls: [dateCall(JSON.stringify({ step: request }))] }]);

  const events = await run();

  assert.equal(requests.length, 50);
  assert.deepEqual(events.at(-1), { type: "error", message: stuckMessage });
});

test("says so when the model ends a turn without any answer", async () => {
  stubModel((request) => request === 0 ? [{ tool_calls: [dateCall()] }] : []);

  const events = await run();

  assert.deepEqual(events.at(-1), { type: "error", message: emptyReplyMessage });
});

test("does not add an error after a written answer", async () => {
  stubModel((request) => request === 0 ? [{ content: "Checking.", tool_calls: [dateCall()] }] : []);

  const events = await run();

  assert.ok(!events.some((event) => event.type === "error"));
});

const shownText = (events: AgentEvent[]) =>
  events.reduce((text, event) => event.type !== "text" ? text : event.replace ? event.text : text + event.text, "");

test("what was written before a lookup gives way to the answer", async () => {
  stubModel((request) => request === 0 ? [{ content: "Let me check.", tool_calls: [dateCall()] }] : [{ content: "It is " }, { content: "Friday." }]);

  assert.equal(shownText(await run()), "It is Friday.");
});

test("what was written with a card stays, and the model is told not to repeat it", async (t) => {
  const card = flawiuszTools.find(({ name }) => name === "delete_stage")!;
  t.mock.method(card, "run", async () => ({ ok: true, value: { kind: "stage", id: 1, name: "Pilot", project: { id: 2, name: "App" }, tasks: 3 } }));
  stubModel((request) => request === 0
    ? [{ content: "It has three tasks." }, { tool_calls: [{ index: 0, id: "card", function: { name: "delete_stage", arguments: '{"stage_id":1}' } }] }]
    : [{ content: "Confirm on the card." }]);

  const events = await run();

  assert.equal(shownText(events), "It has three tasks.\n\nConfirm on the card.");
  assert.ok(events.some((event) => event.type === "removal" && event.removal.name === "Pilot"));
  assert.ok(!events.some((event) => event.type === "workspace-updated"));
  assert.match(requests[1].messages.at(-1)!.content, /Nothing has been removed yet.*do not repeat it/);
});

test("the suggested next message is kept out of the text, however it is cut into chunks", async () => {
  stubModel(() => ["Two tasks ", "are late.\n\n<", "ne", "xt>Write to ", "Julia</ne", "xt>"].map((content) => ({ content })));

  const events = await run();

  assert.equal(events.flatMap((event) => event.type === "text" ? [event.text] : []).join(""), "Two tasks are late.");
  assert.deepEqual(events.at(-1), { type: "suggestion", text: "Write to Julia" });
});

test("the message just sent is not suggested again", async () => {
  stubModel(() => [{ content: "Hello!<next>hi.</next>" }]);

  assert.ok(!(await run()).some((event) => event.type === "suggestion"));
});

test("text that only looks like a suggestion stays", async () => {
  stubModel(() => [{ content: "1 <" }, { content: " 2 and <new" }, { content: "> <n" }]);

  const events = await run();

  assert.equal(events.flatMap((event) => event.type === "text" ? [event.text] : []).join(""), "1 < 2 and <new> <n");
  assert.ok(!events.some((event) => event.type === "suggestion"));
});

test("a question with answers to click ends the turn without repeating it as text", async () => {
  stubModel(() => [{ tool_calls: [{ index: 0, id: "ask", function: {
    name: "ask_user", arguments: JSON.stringify({ question: "Who?", options: ["Ola", "Adam"] }),
  } }] }]);

  const events = await run();

  assert.equal(requests.length, 1);
  assert.ok(events.some((event) => event.type === "choices"));
  assert.ok(!events.some((event) => event.type === "text" || event.type === "error"));
});

test("stops when the model keeps repeating the same tool call", async () => {
  stubModel(() => [{ tool_calls: [dateCall()] }]);

  const events = await run();

  assert.equal(requests.length, 4);
  assert.deepEqual(events.at(-1), { type: "error", message: stuckMessage });
});

test("advertises shared task writes and does not refresh after denied writes", async () => {
  const taskWrites = [
    { name: "create_task", args: { project_id: 1, title: "Plan the release" } },
    { name: "update_task_status", args: { task_id: 1, status: "IN_PROGRESS" } },
    { name: "add_comment", args: { task_id: 1, body: "Ready for review" } },
  ];
  stubModel((request) => request === 0
    ? [{ tool_calls: taskWrites.map(({ name, args }, index) => ({
        index, id: `write_${index}`, function: { name, arguments: JSON.stringify(args) },
      })) }]
    : [{ content: "Please sign in." }]);

  const events = await run();
  for (const { name } of taskWrites) {
    assert.ok(requests[0].tools.some((tool) => tool.function.name === name));
    assert.equal(flawiuszTools.find((tool) => tool.name === name), mcpWriteTools().find((tool) => tool.name === name));
  }
  const results = requests[1].messages.filter((message) => message.role === "tool");
  assert.equal(results.length, 3);
  for (const message of results) assert.deepEqual(JSON.parse(message.content), { ok: false, error: "Sign in first." });
  assert.ok(!events.some((event) => event.type === "workspace-updated"));
});

test("refreshes after a successful task write and reuses its result if repeated", async (t) => {
  const tool = flawiuszTools.find(({ name }) => name === "create_task");
  assert.ok(tool);
  const write = t.mock.method(tool, "run", async () => ({ ok: true, value: { id: 17 } }));
  stubModel((request) => request < 2
    ? [{ tool_calls: [{ index: 0, id: `write_${request}`, function: {
        name: "create_task", arguments: '{"project_id":1,"title":"Plan the release"}',
      } }] }]
    : [{ content: "Task created." }]);

  const events = await run();
  assert.equal(write.mock.callCount(), 1);
  assert.equal(events.filter((event) => event.type === "workspace-updated").length, 1);
  assert.deepEqual(requests[2].messages.filter(({ role }) => role === "tool").map(({ content }) => JSON.parse(content)), [
    { ok: true, value: { id: 17 } }, { ok: true, value: { id: 17 } },
  ]);
});

test("announces a change before making it and marks it once saved", async (t) => {
  const tool = flawiuszTools.find(({ name }) => name === "create_task")!;
  t.mock.method(tool, "run", async () => ({ ok: true, value: { id: 17, title: "Plan", project_id: 1 } }));
  stubModel((request) => request === 0
    ? [{ tool_calls: [{ index: 0, id: "write", function: { name: "create_task", arguments: '{"project_id":1,"title":"Plan"}' } }] }]
    : [{ content: "Added." }]);

  const events = await run();
  const saving = events.findIndex((event) => event.type === "status" && event.saving);
  const saved = events.findIndex((event) => event.type === "tool-activity" && event.changed);
  assert.ok(saving >= 0 && saving < saved);
});

test("asks for text without stray characters instead of saving it", async (t) => {
  const tool = flawiuszTools.find(({ name }) => name === "create_task")!;
  const write = t.mock.method(tool, "run", async () => ({ ok: true, value: { id: 17 } }));
  const call = (title: string) => [{ tool_calls: [{ index: 0, id: "write", function: {
    name: "create_task", arguments: JSON.stringify({ project_id: 1, title }) } }] }];
  stubModel((request) => request === 0 ? call("Testy探索") : request === 1 ? call("Testy") : [{ content: "Done" }]);

  await run();
  assert.equal(write.mock.callCount(), 1);
  assert.match(requests[1].messages.at(-1)!.content, /Nothing was done/);
});

test("never suggests deleting, nor what a button on the card does", () => {
  assert.equal(allowedSuggestion('Usuń zadanie "Launch announcement"', false), false);
  assert.equal(allowedSuggestion("Delete the task", false), false);
  assert.equal(allowedSuggestion("Wyślij maila do Zofii", true), false);
  assert.equal(allowedSuggestion("Wyślij maila do Zofii", false), true);
  assert.equal(allowedSuggestion("Show my upcoming absences", true), true);
});

test("gives up when the model goes silent, keep-alive comments or not", async () => {
  globalThis.fetch = (async (_url: string, init: RequestInit) => new Response(new ReadableStream({
    start(controller) {
      const beat = setInterval(() => controller.enqueue(new TextEncoder().encode(": PROCESSING\n")), 10);
      init.signal!.addEventListener("abort", () => { clearInterval(beat); controller.error(init.signal!.reason); });
    },
  }))) as typeof fetch;

  await assert.rejects(
    streamCompletion({ baseUrl: "http://model.test", model: "test", apiKey: "test" }, [], [], () => {}, new AbortController().signal, 60),
    ModelTimeoutError,
  );
});
