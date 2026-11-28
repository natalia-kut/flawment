import type { WebhookKind } from "@/src/generated/prisma/enums";

/**
 * What a delivery says, before Slack or Discord formatting. Stored in the
 * outbox as it was when the change happened: a channel message is a record of
 * that moment, unlike the bell, which shows names as they are now.
 */
export type WebhookLine = { who?: string; text: string; what?: string; url?: string };
export type WebhookMessage = { project: string; projectUrl: string; lines: WebhookLine[] };

/** Slack reads <…> as links and mentions (<!channel>), and & as an entity. */
const slackText = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** Discord markdown would otherwise turn a task called "*urgent*" into italics. */
const discordText = (value: string) => value.replace(/([\\*_~`|>[\]()#-])/g, "\\$1");

function plain(line: WebhookLine) {
  return [line.who, line.text, line.what].filter(Boolean).join(" ");
}

function slackLine(line: WebhookLine) {
  const what = line.what && (line.url ? `*<${line.url}|${slackText(line.what)}>*` : `*${slackText(line.what)}*`);
  return [line.who && `*${slackText(line.who)}*`, slackText(line.text), what].filter(Boolean).join(" ");
}

function discordLine(line: WebhookLine) {
  const what = line.what && (line.url ? `**[${discordText(line.what)}](${line.url})**` : `**${discordText(line.what)}**`);
  return [line.who && `**${discordText(line.who)}**`, discordText(line.text), what].filter(Boolean).join(" ");
}

/** The JSON body Slack's or Discord's incoming webhook expects. */
export function webhookBody(kind: WebhookKind, message: WebhookMessage) {
  if (kind === "SLACK") {
    return {
      // Shown in notifications and by clients that do not draw blocks; Slack reads mentions here too.
      text: slackText(`${message.project}: ${message.lines.map(plain).join("; ")}`).slice(0, 3000),
      blocks: [
        { type: "section", text: { type: "mrkdwn", text: message.lines.map(slackLine).join("\n").slice(0, 3000) } },
        { type: "context", elements: [{ type: "mrkdwn", text: `Flawment · <${message.projectUrl}|${slackText(message.project)}>` }] },
      ],
    };
  }
  return {
    username: "Flawment",
    // No @everyone, @here or role pings, whatever a task is called.
    allowed_mentions: { parse: [] },
    embeds: [{
      description: message.lines.map(discordLine).join("\n").slice(0, 4000),
      color: 0x1f6f68,
      footer: { text: `Flawment · ${message.project}`.slice(0, 2048) },
      url: message.projectUrl,
    }],
  };
}
