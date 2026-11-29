import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../../lib/prisma";
import { changeTaskStatus, createTask } from "../../lib/tasks/service";
import { createWebhook, deleteWebhook, listWebhooks, testWebhook, updateWebhookEvents, WebhookError } from "../../lib/webhooks/service";
import { deliverPending, MAX_ATTEMPTS } from "../../lib/webhooks/deliver";
import type { WebhookMessage } from "../../lib/webhooks/format";
import { sendDueReminders } from "../../lib/notifications/reminders";
import { getNotifications } from "../../lib/notifications/data";
import { addDays, workspaceToday } from "../../lib/time-off/dates";
import { GET as cron } from "../../app/api/cron/daily/route";
import type { Actor } from "../../lib/rbac";

function form(values: Record<string, string | number | string[]>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) for (const item of [value].flat()) data.append(key, String(item));
  return data;
}
const actorOf = (user: { id: number; role: Actor["role"] }): Actor => ({ id: user.id, role: user.role });

/** A stand-in for fetch that records what would have been posted. */
function fakeSend(status = 200) {
  const posts: { url: string; body: unknown }[] = [];
  const send = async (url: string, init: RequestInit) => {
    posts.push({ url, body: JSON.parse(String(init.body)) });
    return new Response(null, { status });
  };
  return { posts, send };
}

const slack = (tag: string) => `https://hooks.slack.com/services/T${tag}/B${tag}/x${tag}`;

test("a project's channels hear of its events through the outbox", async () => {
  const prefix = "hook-" + randomUUID().slice(0, 8);
  const tag = prefix.replace(/\W/g, "");
  try {
    const person = (name: string) => prisma.user.create({ data: {
      username: prefix + name, email: `${prefix}${name}@example.test`, password: "x", first_name: name, last_name: "Hook",
    } });
    const owner = await person("Olga");
    const helper = await person("Wit");
    const project = await prisma.project.create({ data: {
      name: prefix + " site", start_date: new Date("2026-01-01"), owner_id: owner.id,
      memberships: { create: [{ user_id: owner.id, role: "OWNER" }, { user_id: helper.id, role: "CONTRIBUTOR" }] },
    } });
    const pending = () => prisma.webhookDelivery.findMany({ where: { webhook: { project_id: project.id }, sent_at: null } });
    // Only those who may change the project connect channels, and only Slack or Discord addresses.
    const hookForm = (extra: Record<string, string | string[]> = {}) =>
      form({ project_id: project.id, name: "#site", url: slack(tag), events: ["TASK_ASSIGNED", "TASK_STATUS", "TASK_DUE"], ...extra });
    await assert.rejects(createWebhook(actorOf(helper), hookForm()), /owner or coordinators/);
    await assert.rejects(createWebhook(actorOf(owner), hookForm({ url: "https://evil.test/hook" })), WebhookError);
    await assert.rejects(createWebhook(actorOf(owner), hookForm({ events: [] })), /at least one event/);
    await assert.rejects(createWebhook(actorOf(owner), hookForm({ events: ["TITLE_REQUEST"] })), /from the list/);
    const { id: hookId } = await createWebhook(actorOf(owner), hookForm());
    await assert.rejects(createWebhook(actorOf(owner), hookForm()), /already connected/);
    const [listed] = await listWebhooks(actorOf(owner), project.id);
    assert.equal(listed.kind, "SLACK");
    assert.equal(listed.urlEnd, "…" + slack(tag).slice(-6), "only the end of the secret address");
    await assert.rejects(listWebhooks(actorOf(helper), project.id), WebhookError);

    // An assignment is queued with the channel wording, even when nobody gets a bell notification.
    const task = await createTask(actorOf(owner), form({ project_id: project.id, title: "Ship it", priority: "HIGH", assigned_to: owner.id }));
    let queued = await pending();
    assert.equal(queued.length, 1);
    const message = queued[0].message as WebhookMessage;
    assert.deepEqual(message.lines, [{ who: "Olga Hook", text: "assigned Olga Hook:", what: "Ship it", url: `http://localhost:3000/?task=${task.id}` }]);
    assert.equal(message.project, prefix + " site");

    // A status change that fails leaves nothing in the outbox.
    await assert.rejects(changeTaskStatus(actorOf(owner), form({ project_id: project.id, task_id: task.id, status: "DONE", expected_status: "TO_DO" })));
    assert.equal((await pending()).length, 1);

    // Sending: a failure keeps the message for later with its reason; a success marks it sent, once.
    const down = fakeSend(500);
    assert.deepEqual(await deliverPending(new Date(), down.send), { sent: 0, failed: 1 });
    queued = await pending();
    assert.equal(queued[0].attempts, 1);
    assert.equal(queued[0].last_error, "Slack answered 500");
    assert.equal((await listWebhooks(actorOf(owner), project.id))[0].lastDelivery?.ok, false);
    const later = new Date(queued[0].next_attempt_at.getTime() + 1000);
    const up = fakeSend();
    assert.deepEqual(await deliverPending(later, up.send), { sent: 1, failed: 0 });
    assert.equal(up.posts[0].url, slack(tag));
    assert.match(JSON.stringify(up.posts[0].body), /assigned Olga Hook/);
    assert.deepEqual(await deliverPending(later, up.send), { sent: 0, failed: 0 }, "never posted twice");

    // An event the channel does not follow is not queued; changing what it follows takes effect.
    await changeTaskStatus(actorOf(owner), form({ project_id: project.id, task_id: task.id, status: "IN_PROGRESS", expected_status: "TO_DO" }));
    assert.equal((await pending()).length, 1);
    await updateWebhookEvents(actorOf(owner), form({ webhook_id: hookId, events: ["TASK_DUE"] }));
    await changeTaskStatus(actorOf(owner), form({ project_id: project.id, task_id: task.id, status: "IN_REVIEW", expected_status: "IN_PROGRESS" }));
    assert.equal((await pending()).length, 1);

    // A delivery that keeps failing is given up after MAX_ATTEMPTS tries.
    await prisma.webhookDelivery.updateMany({ where: { webhook_id: hookId, sent_at: null }, data: { attempts: MAX_ATTEMPTS } });
    assert.deepEqual(await deliverPending(new Date(Date.now() + 86_400_000), up.send), { sent: 0, failed: 0 });

    // The test button posts at once and reports a failure in words.
    assert.deepEqual(await testWebhook(actorOf(owner), hookId, fakeSend().send), { ok: true });
    assert.deepEqual(await testWebhook(actorOf(owner), hookId, fakeSend(404).send), { ok: false, error: "Slack answered 404" });

    // Morning reminders: the assignee hears of each task, the channel gets one list; a rerun adds nothing.
    await prisma.webhookDelivery.deleteMany({ where: { webhook_id: hookId } });
    const today = workspaceToday();
    await prisma.task.update({ where: { id: task.id }, data: { deadline: new Date(today) } });
    await createTask(actorOf(owner), form({ project_id: project.id, title: "Write notes", priority: "LOW", assigned_to: helper.id, deadline: addDays(today, 1) }));
    await createTask(actorOf(owner), form({ project_id: project.id, title: "Far away", priority: "LOW", assigned_to: helper.id, deadline: addDays(today, 5) }));
    const first = await sendDueReminders(today);
    assert.ok(first.reminded >= 2);
    const digest = (await pending()).map((delivery) => delivery.message as WebhookMessage);
    assert.equal(digest.length, 1, "one message per channel");
    assert.deepEqual(digest[0].lines.map((line) => `${line.who} ${line.text.split(" ").slice(0, 2).join(" ")} ${line.what}`), [
      "Olga Hook due today, Ship it", "Wit Hook due tomorrow, Write notes",
    ]);
    const [reminder] = (await getNotifications(actorOf(helper))).items.filter((item) => item.type === "TASK_DUE");
    assert.equal(reminder.task?.title, "Write notes");
    const again = await sendDueReminders(today);
    assert.equal((await pending()).length, 1);
    assert.equal(again.channels, 0);
    // The next day counts afresh, however late today's run was. Counted for this project only:
    // the job covers the whole database, sample data included.
    const reminders = () => prisma.notification.count({ where: { type: "TASK_DUE", task: { project_id: project.id } } });
    const before = await reminders();
    await sendDueReminders(addDays(today, 1));
    assert.equal(await reminders() - before, 2, "Ship it, now overdue, and Write notes, now due today");
    assert.equal((await pending()).length, 2);

    // The cron is closed without the secret, and to a wrong one.
    const saved = process.env.CRON_SECRET;
    try {
      delete process.env.CRON_SECRET;
      assert.equal((await cron(new Request("http://localhost/api/cron/daily"))).status, 401);
      process.env.CRON_SECRET = "right-secret";
      assert.equal((await cron(new Request("http://localhost/api/cron/daily", { headers: { authorization: "Bearer wrong" } }))).status, 401);
    } finally {
      if (saved === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = saved;
    }

    await deleteWebhook(actorOf(owner), hookId);
    assert.equal((await pending()).length, 0, "a disconnected channel's messages go with it");
  } finally {
    // By prefix, so whatever was made before a failure goes too.
    await prisma.project.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.user.deleteMany({ where: { username: { startsWith: prefix } } });
    await prisma.$disconnect();
  }
});
