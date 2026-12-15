import type { ToolResult } from "./define";

/** The app's services read forms; undefined fields are left out. */
export function form(values: Record<string, string | number | undefined>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) if (value !== undefined) data.set(key, String(value));
  return data;
}

/** A refusal from the service is meant for the person; anything else stays generic. */
export async function refusable<T>(Refusal: new (message: string) => Error, call: () => Promise<T>): Promise<ToolResult<T>> {
  try {
    return { ok: true, value: await call() };
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, error: error.message };
    throw error;
  }
}
