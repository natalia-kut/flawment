import type { Mail } from "./send";

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** "13 Dec 2026, 13:35", in the workspace's time zone. */
function until(date: Date) {
  return date.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Warsaw" });
}

/** The email with a one-time link: "your account was created" for an invitation, or a new password. */
export function passwordLinkMail({ kind, to, firstName, username, url, expires }: {
  kind: "INVITE" | "RESET"; to: string; firstName: string; username: string; url: string; expires: Date;
}): Mail {
  const invite = kind === "INVITE";
  const subject = invite ? "Your Flawment account is ready" : "Set a new Flawment password";
  const lines = invite
    ? [`Hi ${firstName},`, `An administrator created a Flawment account for you (username @${username}). Choose your password to sign in:`]
    : [`Hi ${firstName},`, "An administrator made a link for you to set a new Flawment password. Your current password works until you do:"];
  const note = `The link works once, until ${until(expires)}. If you did not expect this email, you can ignore it.`;
  const action = invite ? "Set your password" : "Set a new password";
  const text = [...lines, "", url, "", note].join("\n");
  const html = `<!DOCTYPE html><html><body style="font-family:system-ui,sans-serif;color:#24170d;line-height:1.5">
${lines.map((line) => `<p>${escape(line)}</p>`).join("\n")}
<p><a href="${escape(url)}" style="display:inline-block;padding:10px 18px;border-radius:8px;background:#1f726b;color:#fff;text-decoration:none;font-weight:600">${action}</a></p>
<p style="font-size:13px;color:#6b5a4b">Or open this address: ${escape(url)}<br>${escape(note)}</p>
</body></html>`;
  return { to, subject, text, html };
}
