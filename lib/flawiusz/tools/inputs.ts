import { z } from "zod";
import { isValidDay } from "@/lib/time-off/dates";

export const day = z.iso.date().refine(isValidDay);
// Postgres INT: a larger id would fail in the query instead of finding nothing.
export const recordId = z.number().int().min(1).max(2147483647);

const weekdayName = new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "UTC" });
/** "Friday": returned with saved dates, so the model reports the day it really saved. */
export const weekday = (value: string) => weekdayName.format(new Date(value));
