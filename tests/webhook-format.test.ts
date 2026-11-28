import test from "node:test";
import assert from "node:assert/strict";
import { webhookBody } from "../lib/webhooks/format";
import { webhookKind } from "../lib/webhooks/limits";

test("only Slack's and Discord's own webhook addresses are accepted", () => {
  assert.equal(webhookKind("https://hooks.slack.com/services/T000/B000/abcDEF123"), "SLACK");
  assert.equal(webhookKind("https://discord.com/api/webhooks/123456/abc_DEF-9"), "DISCORD");
  assert.equal(webhookKind("https://discordapp.com/api/webhooks/123456/abc"), "DISCORD");
  for (const url of [
    "http://hooks.slack.com/services/T000/B000/abc", // not https
    "https://hooks.slack.com.evil.test/services/T000/B000/abc",
    "https://evil.test/?u=https://hooks.slack.com/services/T000/B000/abc",
    "https://hooks.slack.com/services/T000/B000/abc/../../x",
    "https://discord.com/api/webhooks/123/abc?wait=true#x",
    "https://user@discord.com/api/webhooks/123/abc",
    "http://localhost:5432/",
    "https://127.0.0.1/api/webhooks/1/a",
  ]) assert.equal(webhookKind(url), null, url);
});

const message = {
  project: "Site <!channel>", projectUrl: "https://flawment.test/?project=1",
  lines: [{ who: "Ann", text: "moved to Done:", what: "<!channel> & @everyone *now*", url: "https://flawment.test/?task=2" }],
};

test("a Slack message cannot mention the channel, whatever a task is called", () => {
  const body = webhookBody("SLACK", message) as { text: string; blocks: { text?: { text: string }; elements?: { text: string }[] }[] };
  const shown = JSON.stringify(body);
  assert.equal(shown.includes("<!channel>"), false);
  assert.match(body.blocks[0].text!.text, /\*Ann\* moved to Done: \*<https:\/\/flawment\.test\/\?task=2\|&lt;!channel&gt; &amp; @everyone \*now\*>\*/);
  assert.match(body.text, /^Site &lt;!channel&gt;: Ann moved to Done:/);
});

test("a Discord message pings nobody and keeps task names literal", () => {
  const body = webhookBody("DISCORD", message) as { allowed_mentions: { parse: string[] }; embeds: { description: string }[] };
  assert.deepEqual(body.allowed_mentions, { parse: [] });
  assert.equal(body.embeds[0].description, "**Ann** moved to Done: **[<!channel\\> & @everyone \\*now\\*](https://flawment.test/?task=2)**");
});
