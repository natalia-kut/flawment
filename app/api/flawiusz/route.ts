import { currentUser } from "@/lib/auth/session";
import { runFlawiusz, type AgentEvent } from "@/lib/flawiusz/agent";
import { parseChosenProject, parseConversation } from "@/lib/flawiusz/conversation";
import { ModelTimeoutError } from "@/lib/flawiusz/llm";
import { slowMessage, unavailableMessage } from "@/lib/flawiusz/phrases";

// Streams Flawiusz's reply as newline-delimited JSON events (see AgentEvent).

export async function POST(request: Request) {
  // Checked before the model is called, so signed-out requests cost nothing.
  const actor = await currentUser();
  if (!actor) return Response.json({ error: "Sign in to use Flawiusz." }, { status: 401 });

  const body: unknown = await request.json().catch(() => null);
  const conversation = parseConversation(body);
  if (!conversation) return Response.json({ error: "Invalid conversation." }, { status: 400 });

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const emit = (event: AgentEvent) => {
        if (!request.signal.aborted) controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };
      try {
        await runFlawiusz(conversation, emit, request.signal, { actor, chosenProjectId: parseChosenProject(body) });
      } catch (error) {
        if (!request.signal.aborted) {
          console.error("Flawiusz failed", error);
          emit({ type: "error", message: error instanceof ModelTimeoutError ? slowMessage : unavailableMessage });
        }
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" },
  });
}
