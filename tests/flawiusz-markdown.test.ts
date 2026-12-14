import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Markdown } from "../components/flawiusz/markdown";

const html = (text: string) => renderToStaticMarkup(createElement(Markdown, { text }));

test("renders http(s) links, and nothing else, as links", () => {
  assert.match(html("See [the docs](https://example.com/a)."), /<a href="https:\/\/example.com\/a" target="_blank" rel="noopener noreferrer nofollow">the docs<\/a>/);
  const unsafe = html("[click](javascript:alert(1)) <img src=x onerror=alert(1)>");
  assert.doesNotMatch(unsafe, /<a |<img/);
  // An image becomes a link to it; nothing loads by itself.
  assert.equal(html("![chart](https://example.com/x.png)"), '<p><a href="https://example.com/x.png" target="_blank" rel="noopener noreferrer nofollow">chart</a></p>');
});

test("italics with underscores, but not inside names like list_tasks", () => {
  assert.match(html("This is _really_ it."), /<em>really<\/em>/);
  assert.doesNotMatch(html("Use list_tasks and get_task."), /<em>/);
});

test("code blocks and tables", () => {
  const code = html("Before\n```ts\nconst a = 1;\n**not bold**\n```\nAfter");
  assert.match(code, /<pre><code>const a = 1;\n\*\*not bold\*\*<\/code><\/pre>/);
  assert.match(code, /<p>After<\/p>/);
  const table = html("| Task | Due |\n|---|---|\n| Ship it | **Friday** |");
  assert.match(table, /<th>Task<\/th><th>Due<\/th>/);
  assert.match(table, /<td>Ship it<\/td><td><strong>Friday<\/strong><\/td>/);
  assert.match(html("| just a pipe line"), /<p>\| just a pipe line<\/p>/);
});

test("leaked placeholders become words, and object keys are not variables", () => {
  assert.doesNotMatch(html("Hello {{constructor}} and {{toString}}"), /native code|function/);
  assert.match(html("Hello {{constructor}}"), /Hello constructor/);
});
