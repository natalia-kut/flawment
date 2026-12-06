import test from "node:test";
import assert from "node:assert/strict";
import { passwordLinkMail } from "../lib/mail/password-link-mail";

const base = { to: "iga@example.test", firstName: "Iga", username: "iga.nowak", url: "https://app.test/set-password?token=abc", expires: new Date("2026-12-13T12:35:00Z") };

test("an invitation email says the account is ready and carries the link and its expiry", () => {
  const mail = passwordLinkMail({ ...base, kind: "INVITE" });
  assert.equal(mail.to, "iga@example.test");
  assert.equal(mail.subject, "Your Flawment account is ready");
  assert.match(mail.text, /@iga\.nowak/);
  assert.match(mail.text, /https:\/\/app\.test\/set-password\?token=abc/);
  assert.match(mail.text, /until 13 Dec 2026, 13:35/, "in Warsaw time");
  assert.match(mail.html, /href="https:\/\/app\.test\/set-password\?token=abc"/);
});

test("a new password email says the current password still works, and names are escaped in HTML", () => {
  const mail = passwordLinkMail({ ...base, kind: "RESET", firstName: "<b>Iga</b>" });
  assert.equal(mail.subject, "Set a new Flawment password");
  assert.match(mail.text, /current password works until you do/);
  assert.doesNotMatch(mail.html, /<b>Iga<\/b>/);
  assert.match(mail.html, /&lt;b&gt;Iga&lt;\/b&gt;/);
});
