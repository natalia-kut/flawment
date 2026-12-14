import { z } from "zod";
import { getNotifications } from "@/lib/notifications/data";
import { notificationText } from "@/lib/notifications/labels";
import { defineTool } from "./define";

export const listNotifications = defineTool({
  name: "list_notifications",
  description: "Lists the user's latest notifications (up to 30, newest first) as sentences, with the number still unread. Use it for \"what's new\" questions. Reading them here does not mark them read.",
  status: "Checking what's new…",
  input: z.object({ unread_only: z.boolean().optional() }),
  async run({ unread_only }, { actor }) {
    if (!actor) return { ok: false, error: "Sign in first." };
    const { unread, items } = await getNotifications(actor);
    return { ok: true, value: {
      unread,
      notifications: items.filter((item) => !unread_only || !item.read).map((item) => {
        const { who, text, what } = notificationText(item);
        return {
          text: `${who} ${text} ${what}`.trim(), at: item.createdAt, read: item.read,
          task_id: item.task?.id ?? null, project: item.project?.name ?? null,
        };
      }),
    } };
  },
});
