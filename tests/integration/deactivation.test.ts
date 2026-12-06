import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../../lib/prisma";
import { deactivateAccount, reactivateAccount } from "../../lib/people/accounts";
import { authenticate } from "../../lib/auth/service";
import { hashPassword } from "../../lib/auth/password";
import { createPasswordLink, findPasswordLink } from "../../lib/auth/password-links";

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

test("a deactivated account keeps its work but cannot sign in, and can be reactivated", async () => {
  const prefix = "deact-" + randomUUID().slice(0, 8);
  const password = await hashPassword("leaver password 1");
  const make = (name: string, role: "USER" | "SUPER_ADMIN" = "USER") => prisma.user.create({ data: {
    username: `${prefix}-${name}`, email: `${prefix}-${name}@example.test`, password, first_name: "Test", last_name: name, role,
  } });
  const admin = await make("admin", "SUPER_ADMIN");
  const leaver = await make("leaver");
  const other = await make("other");
  const team = await prisma.team.create({ data: { name: prefix, name_key: prefix } });
  await prisma.user.update({ where: { id: leaver.id }, data: { team_id: team.id, team_lead: true } });
  const project = await prisma.project.create({ data: {
    name: prefix, start_date: new Date("2026-10-25"), owner_id: leaver.id,
    memberships: { create: [{ user_id: leaver.id, role: "OWNER" }, { user_id: other.id, role: "CONTRIBUTOR" }] },
  } });
  const task = (title: string, status: "TO_DO" | "IN_REVIEW" | "COMPLETED") => prisma.task.create({ data: {
    project_id: project.id, title, status, created_by: leaver.id, assigned_to: leaver.id,
  } });
  try {
    const open = await task("open", "TO_DO");
    const review = await task("review", "IN_REVIEW");
    const done = await task("done", "COMPLETED");
    await prisma.session.create({ data: { token_hash: prefix + "-session", user_id: leaver.id, expires_at: new Date(Date.now() + 3_600_000) } });
    const link = await createPasswordLink(admin, leaver.id);

    await assert.rejects(deactivateAccount(other, leaver.id), /Only administrators/);
    await assert.rejects(deactivateAccount(admin, admin.id), /your own account/);
    assert.deepEqual(await deactivateAccount(admin, leaver.id), { unassigned: 2 });
    await assert.rejects(deactivateAccount(admin, leaver.id), /already deactivated/);

    const saved = await prisma.user.findUniqueOrThrow({ where: { id: leaver.id } });
    assert.equal(saved.is_active, false);
    assert.ok(saved.deactivated_at);
    assert.equal(saved.team_lead, false);
    assert.equal(saved.team_id, team.id, "the team stays recorded");
    assert.equal(await prisma.session.count({ where: { user_id: leaver.id } }), 0);
    assert.equal(await findPasswordLink(link.token), null);
    const tasks = await prisma.task.findMany({ where: { id: { in: [open.id, review.id, done.id] } }, orderBy: { id: "asc" } });
    assert.deepEqual(tasks.map((t) => t.assigned_to), [null, null, leaver.id], "finished work keeps who did it");
    assert.ok(tasks.every((t) => t.created_by === leaver.id));
    assert.equal((await prisma.project.findUniqueOrThrow({ where: { id: project.id } })).owner_id, leaver.id);
    assert.match((await authenticate(form({ email: leaver.email, password: "leaver password 1" }))).error ?? "", /Invalid/);

    await reactivateAccount(admin, leaver.id);
    await assert.rejects(reactivateAccount(admin, leaver.id), /already active/);
    assert.deepEqual(await authenticate(form({ email: leaver.email, password: "leaver password 1" })), { userId: leaver.id });
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: leaver.id } })).deactivated_at, null);
  } finally {
    await prisma.project.deleteMany({ where: { id: project.id } });
    await prisma.team.deleteMany({ where: { id: team.id } });
    await prisma.user.deleteMany({ where: { id: { in: [admin.id, leaver.id, other.id] } } });
  }
});

test("the last active administrator cannot be deactivated", async () => {
  const prefix = "deact-admin-" + randomUUID().slice(0, 8);
  const make = (name: string) => prisma.user.create({ data: {
    username: `${prefix}-${name}`, email: `${prefix}-${name}@example.test`, password: "none", first_name: "Test", last_name: name, role: "SUPER_ADMIN",
  } });
  const first = await make("first");
  const second = await make("second");
  // Every other administrator, seeded or left by another test, is set aside for the check.
  const others = await prisma.user.findMany({ where: { role: "SUPER_ADMIN", is_active: true, id: { notIn: [first.id, second.id] } }, select: { id: true } });
  await prisma.user.updateMany({ where: { id: { in: others.map((u) => u.id) } }, data: { is_active: false } });
  try {
    await deactivateAccount(first, second.id);
    await assert.rejects(deactivateAccount(second, first.id), /at least one active administrator/);
  } finally {
    await prisma.user.updateMany({ where: { id: { in: others.map((u) => u.id) } }, data: { is_active: true } });
    await prisma.user.deleteMany({ where: { id: { in: [first.id, second.id] } } });
    await prisma.$disconnect();
  }
});
