import { z } from "zod";
import { isValidDay } from "@/lib/time-off/dates";

export const day = z.iso.date().refine(isValidDay);
// Postgres INT: a larger id would fail in the query instead of finding nothing.
export const recordId = z.number().int().min(1).max(2147483647);
