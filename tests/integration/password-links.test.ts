import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { prisma } from "../../lib/prisma";
import { authenticate } from "../../lib/auth/service";
import { hashPassword, verifyPassword } from "../../lib/auth/password";
import { cancelInvitation, createPasswordLink, findPasswordLink, inviteAccount, NO_PASSWORD, setPasswordFromLink } from "../../lib/auth/password-links";

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}
const errorOf = (result: { error: string } | { userId: number }) => "error" in result ? result.error : "";

test("a super admin invites someone, who sets their own password once from the link", async () => {
  const prefix = "invite-" + randomUUID().slice(0, 8);
  const admin = await prisma.user.create({ data: { username: prefix + "-admin", email: prefix + "-admin@example.test", password: NO_PASSWORD, first_name: "Ada", last_name: "Admin", role: "SUPER_ADMIN" } });
  const plain = await prisma.user.create({ data: { username: prefix + "-user", email: prefix + "-user@example.test", password: NO_PASSWORD, first_name: "Uma", last_name: "User" } });
  const team = await prisma.team.create({ data: { name: prefix, name_key: prefix } });
  const details = { first_name: "Iga", last_name: "Nowak", email: prefix + "@example.test", username: prefix, team_id: String(team.id) };
  let invitedId: number | undefined;
  try {
    await assert.rejects(inviteAccount(plain, form(details)), /Only administrators/);
    const invite = await inviteAccount(admin, form(details));
    invitedId = invite.userId;
    assert.equal(invite.kind, "INVITE");
    const created = await prisma.user.findUniqueOrThrow({ where: { id: invite.userId } });
    assert.equal(created.password, NO_PASSWORD);
    assert.equal(created.team_id, team.id);
    await assert.rejects(inviteAccount(admin, form(details)), /already registered/);

    // No password yet: nothing signs in, not even the placeholder itself.
    assert.match(errorOf(await authenticate(form({ email: details.email, password: NO_PASSWORD }))), /Invalid/);

    assert.deepEqual(await findPasswordLink(invite.token), { kind: "INVITE", first_name: "Iga", email: details.email, username: prefix });
    assert.equal(await findPasswordLink("f".repeat(64)), null);
    assert.equal(await findPasswordLink("not a token"), null);

    const set = (token: string, password: string, confirm = password) => setPasswordFromLink(form({ token, password, confirm_password: confirm }));
    assert.match(errorOf(await set(invite.token, "short")), /between 10 and 128/);
    assert.match(errorOf(await set(invite.token, "first password 1", "other password 2")), /do not match/);
    assert.deepEqual(await set(invite.token, "first password 1"), { userId: invite.userId });
    assert.match(errorOf(await set(invite.token, "second password 2")), /expired or was already used/, "a link works once");
    assert.equal(await findPasswordLink(invite.token), null);
    assert.deepEqual(await authenticate(form({ email: details.email, password: "first password 1" })), { userId: invite.userId });
  } finally {
    if (invitedId) await prisma.user.delete({ where: { id: invitedId } });
    await prisma.team.delete({ where: { id: team.id } });
    await prisma.user.deleteMany({ where: { id: { in: [admin.id, plain.id] } } });
  }
});

test("an invitation can be revoked until the person sets a password", async () => {
  const prefix = "cancel-" + randomUUID().slice(0, 8);
  const admin = await prisma.user.create({ data: { username: prefix + "-admin", email: prefix + "-admin@example.test", password: NO_PASSWORD, first_name: "Ada", last_name: "Admin", role: "SUPER_ADMIN" } });
  const ids: number[] = [admin.id];
  try {
    const invite = (who: string) => inviteAccount(admin, form({ first_name: "Iga", last_name: "Nowak", email: `${prefix}-${who}@example.test`, username: `${prefix}-${who}` }));
    const unused = await invite("unused");
    ids.push(unused.userId);
    await assert.rejects(cancelInvitation({ id: unused.userId, role: "USER" }, unused.userId), /Only administrators/);
    await cancelInvitation(admin, unused.userId);
    assert.equal(await prisma.user.count({ where: { id: unused.userId } }), 0);
    assert.equal(await findPasswordLink(unused.token), null, "the link stops working");

    const joined = await invite("joined");
    ids.push(joined.userId);
    await setPasswordFromLink(form({ token: joined.token, password: "joined password 1", confirm_password: "joined password 1" }));
    await assert.rejects(cancelInvitation(admin, joined.userId), /already set a password/);
    await assert.rejects(cancelInvitation(admin, admin.id), /already set a password/, "never an administrator");
  } finally {
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  }
});

test("a reset link replaces the previous one, expires, and signs the person out everywhere", async () => {
  const prefix = "reset-" + randomUUID().slice(0, 8);
  const admin = await prisma.user.create({ data: { username: prefix + "-admin", email: prefix + "-admin@example.test", password: NO_PASSWORD, first_name: "Ada", last_name: "Admin", role: "SUPER_ADMIN" } });
  const user = await prisma.user.create({ data: { username: prefix, email: prefix + "@example.test", password: await hashPassword("old password 1"), first_name: "Ola", last_name: "Lost" } });
  const emailKey = createHash("sha256").update(user.email).digest("hex");
  try {
    const first = await createPasswordLink(admin, user.id);
    assert.equal(first.kind, "RESET");
    const second = await createPasswordLink(admin, user.id);
    assert.equal(await findPasswordLink(first.token), null, "a new link replaces the old one");

    // The old password still works until a new one is set.
    assert.deepEqual(await authenticate(form({ email: user.email, password: "old password 1" })), { userId: user.id });
    await prisma.session.create({ data: { token_hash: prefix + "-session", user_id: user.id, expires_at: new Date(Date.now() + 3_600_000) } });
    await prisma.apiToken.create({ data: { user_id: user.id, name: "laptop", token_hash: prefix + "-token", prefix: "x", scopes: ["MCP_READ"], expires_at: new Date(Date.now() + 3_600_000) } });
    await prisma.loginAttempt.create({ data: { key: emailKey, count: 11, expires_at: new Date(Date.now() + 600_000) } });

    assert.deepEqual(await setPasswordFromLink(form({ token: second.token, password: "new password 2", confirm_password: "new password 2" })), { userId: user.id });
    const saved = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    assert.equal(await verifyPassword("new password 2", saved.password), true);
    assert.equal(await prisma.session.count({ where: { user_id: user.id } }), 0);
    assert.equal(await prisma.apiToken.count({ where: { user_id: user.id } }), 0);
    assert.equal(await prisma.loginAttempt.count({ where: { key: emailKey } }), 0, "a locked-out person can sign in at once");

    const late = await createPasswordLink(admin, user.id);
    await prisma.passwordLink.update({ where: { user_id: user.id }, data: { expires_at: new Date(Date.now() - 1000) } });
    assert.equal(await findPasswordLink(late.token), null);
    assert.match(errorOf(await setPasswordFromLink(form({ token: late.token, password: "late password 3", confirm_password: "late password 3" }))), /expired/);
  } finally {
    await prisma.loginAttempt.deleteMany({ where: { key: emailKey } });
    await prisma.user.deleteMany({ where: { id: { in: [admin.id, user.id] } } });
    await prisma.$disconnect();
  }
});
