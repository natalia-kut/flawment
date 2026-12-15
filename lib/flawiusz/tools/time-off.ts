import { z } from "zod";
import { workspaceToday } from "@/lib/time-off/dates";
import { mutateTimeOff, TimeOffError } from "@/lib/time-off/service";
import { defineTool } from "./define";
import { day, recordId, weekday } from "./inputs";
import { form, refusable } from "./service-call";

export const addTimeOff = defineTool({
  name: "add_time_off",
  description: "Records the user's own time off (both days included), as on their Time off page. Nobody can add it for someone else. Ask for the type if the user did not make it clear.",
  status: "Adding your time off…",
  changesWorkspace: true,
  input: z.object({
    type: z.enum(["VACATION", "SICK_LEAVE", "BUSINESS_TRIP", "OTHER"]),
    from: day, to: day.optional(), note: z.string().trim().max(200).optional(),
  }),
  async run({ type, from, to, note }, { actor }) {
    if (!actor) return { ok: false, error: "Sign in first." };
    to ??= from;
    const result = await refusable(TimeOffError, () =>
      mutateTimeOff(actor, form({ operation: "create", type, start_date: from, end_date: to, note }), workspaceToday()));
    if (!result.ok) return result;
    return { ok: true, value: { id: result.value!.id, type, from, from_weekday: weekday(from), to, to_weekday: weekday(to) } };
  },
  note: ({ id, from, to }) => `Added time off ${from} to ${to}: absence_id ${id}`,
});

export const removeTimeOff = defineTool({
  name: "remove_time_off",
  description: "Removes one of the user's own time off entries. Get its id from list_absences with the user's person_id. Only when the user asks to cancel it.",
  status: "Removing your time off…",
  changesWorkspace: true,
  input: z.object({ absence_id: recordId }),
  async run({ absence_id }, { actor }) {
    if (!actor) return { ok: false, error: "Sign in first." };
    const result = await refusable(TimeOffError, () =>
      mutateTimeOff(actor, form({ operation: "delete", absence_id }), workspaceToday()));
    return result.ok ? { ok: true, value: { id: absence_id, removed: true } } : result;
  },
});
