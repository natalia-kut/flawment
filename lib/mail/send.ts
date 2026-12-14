import { createTransport, type Transporter } from "nodemailer";

export type Mail = { to: string; subject: string; text: string; html: string; replyTo?: string };

/**
 * Whether the app sends email: only with an SMTP server in SMTP_URL (Mailpit locally,
 * a provider in production). Without one, links are passed on by hand.
 */
export function mailConfigured() {
  return !!process.env.SMTP_URL?.trim();
}

let transport: Transporter | undefined;

/** Sends one message. Throws when the server cannot be reached or refuses it. */
export async function sendMail(mail: Mail) {
  const url = process.env.SMTP_URL?.trim();
  if (!url) throw new Error("SMTP_URL is not set.");
  transport ??= createTransport({ url, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000 });
  await transport.sendMail({ from: process.env.MAIL_FROM?.trim() || "Flawment <no-reply@flawment.local>", ...mail });
}
