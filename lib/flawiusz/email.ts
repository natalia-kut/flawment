import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { Actor } from "@/lib/rbac";
import { mailConfigured, sendMail, type Mail } from "@/lib/mail/send";
import { colleaguesWhere } from "./tools/people";
import { recordId } from "./tools/inputs";

export const maxRecipients = 10;

export const emailDraftInput = z.object({
  recipient_ids: z.array(recordId).min(1).max(maxRecipients),
  subject: z.string().trim().min(1).max(150),
  body: z.string().trim().min(1).max(5000),
});

/** What the chat card shows and sends back when the user clicks Send. */
export type EmailDraft = { to: { id: number; name: string }[]; subject: string; body: string };

export class EmailError extends Error {}

/** The recipients, if every one of them is someone the sender works with. */
export async function emailRecipients(actor: Actor, ids: number[]) {
  const unique = [...new Set(ids)];
  const people = await prisma.user.findMany({
    where: { AND: [await colleaguesWhere(actor), { id: { in: unique } }] },
    select: { id: true, first_name: true, last_name: true, email: true },
  });
  if (people.length !== unique.length) throw new EmailError("You can only email people you work with: on a shared project or in your team.");
  return unique.map((id) => people.find((person) => person.id === id)!);
}

export async function prepareEmailDraft(actor: Actor, input: z.infer<typeof emailDraftInput>): Promise<EmailDraft> {
  if (!mailConfigured()) throw new EmailError("Email is not set up in this workspace, so nothing can be sent.");
  const people = await emailRecipients(actor, input.recipient_ids);
  return {
    to: people.map((person) => ({ id: person.id, name: `${person.first_name} ${person.last_name}` })),
    subject: input.subject, body: input.body,
  };
}

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function chatEmail(to: string, sender: { name: string; email: string }, draft: Pick<EmailDraft, "subject" | "body">): Mail {
  const footer = `Sent by ${sender.name} from Flawment. Reply to this email to answer them.`;
  const text = `${draft.body}\n\n--\n${footer}`;
  const html = `<!DOCTYPE html><html><body style="font-family:system-ui,sans-serif;color:#24170d;line-height:1.5">
${draft.body.split(/\n{2,}/).map((paragraph) => `<p>${escape(paragraph).replace(/\n/g, "<br>")}</p>`).join("\n")}
<p style="font-size:13px;color:#6b5a4b;border-top:1px solid #e6dccf;padding-top:8px">${escape(footer)}</p>
</body></html>`;
  return { to, subject: draft.subject, text, html, replyTo: sender.email };
}

/** Sends a draft the user approved: one message per person, so nobody sees the others' addresses. */
export async function sendEmailDraft(actor: Actor, input: z.infer<typeof emailDraftInput>) {
  if (!mailConfigured()) throw new EmailError("Email is not set up in this workspace, so nothing can be sent.");
  const [people, sender] = await Promise.all([
    emailRecipients(actor, input.recipient_ids),
    prisma.user.findUnique({ where: { id: actor.id }, select: { first_name: true, last_name: true, email: true } }),
  ]);
  if (!sender) throw new EmailError("Sign in to send email.");
  const from = { name: `${sender.first_name} ${sender.last_name}`, email: sender.email };
  const failed: number[] = [];
  for (const person of people) {
    try {
      await sendMail(chatEmail(person.email, from, input));
    } catch (error) {
      console.error("Could not send chat email", error);
      failed.push(person.id);
    }
  }
  return { sent: people.length - failed.length, failed };
}
