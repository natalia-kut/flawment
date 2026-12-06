import test from "node:test";
import assert from "node:assert/strict";
import { dailyRunDue, schedulerEnabled, workspaceHour } from "../lib/cron/scheduler";

test("the morning run is due from 6:00 Warsaw time, once a day", () => {
  // 4:59 UTC is 5:59 in Warsaw in winter: not yet.
  assert.equal(dailyRunDue(new Date("2026-12-07T04:59:00Z"), "2026-12-06"), false);
  assert.equal(dailyRunDue(new Date("2026-12-07T05:00:00Z"), "2026-12-06"), true);
  // Already done today.
  assert.equal(dailyRunDue(new Date("2026-12-07T05:15:00Z"), "2026-12-07"), false);
  // A server started in the evening catches up at once.
  assert.equal(dailyRunDue(new Date("2026-12-07T19:00:00Z"), null), true);
  // Summer time: 6:00 in Warsaw is 4:00 UTC.
  assert.equal(workspaceHour(new Date("2026-07-01T04:00:00Z")), 6);
  assert.equal(dailyRunDue(new Date("2026-07-01T03:59:00Z"), "2026-06-30"), false);
});

test("the scheduler stays off on Vercel, when turned off and during a build", () => {
  assert.equal(schedulerEnabled({}), true);
  assert.equal(schedulerEnabled({ VERCEL: "1" }), false);
  assert.equal(schedulerEnabled({ DAILY_JOBS: "off" }), false);
  assert.equal(schedulerEnabled({ NEXT_PHASE: "phase-production-build" }), false);
});
