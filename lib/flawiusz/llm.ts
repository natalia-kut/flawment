// Minimal streaming client for OpenRouter's OpenAI-compatible chat endpoint.

export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };

export type ChatMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string; reasoning?: string; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

export type ToolSpec = {
  type: "function";
  function: { name: string; description: string; parameters: unknown };
};

export type LlmConfig = { baseUrl: string; model: string; apiKey: string };

export function llmConfig(): LlmConfig | null {
  const baseUrl = process.env.LLM_BASE_URL?.trim();
  const model = process.env.LLM_MODEL?.trim();
  const apiKey = process.env.LLM_API_KEY?.trim();
  return baseUrl && model && apiKey ? { baseUrl: baseUrl.replace(/\/+$/, ""), model, apiKey } : null;
}

/** The model sent nothing for too long; free models sometimes stall without closing the connection. */
export class ModelTimeoutError extends Error {}

const silenceLimit = 90_000;

type StreamChunk = {
  // OpenRouter reports failures after a 200 response this way (rate limit, provider error).
  error?: { message?: string; code?: number | string };
  choices?: {
    finish_reason?: string | null;
    delta?: {
      content?: string | null;
      reasoning?: string | null;
      tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[];
    };
  }[];
};

export async function streamCompletion(
  config: LlmConfig,
  messages: ChatMessage[],
  tools: ToolSpec[],
  onText: (text: string) => void,
  signal: AbortSignal,
  maxSilence = silenceLimit,
): Promise<{ content: string; reasoning: string; toolCalls: ToolCall[] }> {
  const silence = new AbortController();
  const giveUp = () => silence.abort(new ModelTimeoutError(`The model sent nothing for ${maxSilence} ms.`));
  let timer = setTimeout(giveUp, maxSilence);
  // Only real chunks count: keep-alive comments arrive even while the model is stuck.
  const heard = () => {
    clearTimeout(timer);
    timer = setTimeout(giveUp, maxSilence);
  };
  try {
    return await readCompletion(config, messages, tools, onText, AbortSignal.any([signal, silence.signal]), heard);
  } catch (error) {
    throw silence.signal.aborted && !signal.aborted ? silence.signal.reason : error;
  } finally {
    clearTimeout(timer);
  }
}

async function readCompletion(
  config: LlmConfig,
  messages: ChatMessage[],
  tools: ToolSpec[],
  onText: (text: string) => void,
  signal: AbortSignal,
  heard: () => void,
): Promise<{ content: string; reasoning: string; toolCalls: ToolCall[] }> {
  const response = await fetch(`${config.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({ model: config.model, messages, tools, stream: true }),
    signal,
  });
  if (!response.ok || !response.body) {
    throw new Error(`Model server responded with ${response.status}: ${await response.text().catch(() => "")}`);
  }

  let content = "";
  let reasoning = "";
  const calls: { id: string; name: string; arguments: string }[] = [];

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (; ;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      const data = line.trim();
      if (!data.startsWith("data:")) continue;
      const payload = data.slice(5).trim();
      if (payload === "[DONE]") continue;

      let chunk: StreamChunk;
      try {
        chunk = JSON.parse(payload) as StreamChunk;
      } catch {
        // Skip anything that isn't a chunk (keep-alives, partial or malformed lines).
        continue;
      }
      heard();
      if (chunk.error || chunk.choices?.[0]?.finish_reason === "error") {
        throw new Error(`Model server failed mid-answer: ${chunk.error?.message ?? "finish_reason error"} (${chunk.error?.code ?? "no code"})`);
      }
      const delta = chunk.choices?.[0]?.delta;
      if (!delta) continue;

      if (delta.reasoning) reasoning += delta.reasoning;
      if (delta.content) {
        content += delta.content;
        onText(delta.content);
      }

      for (const part of delta.tool_calls ?? []) {
        const call = (calls[part.index ?? 0] ??= { id: "", name: "", arguments: "" });
        if (part.id) call.id = part.id;
        if (part.function?.name) call.name += part.function.name;
        if (part.function?.arguments) call.arguments += part.function.arguments;
      }
    }
  }

  return {
    content,
    reasoning,
    toolCalls: calls
      .filter((call) => call.name)
      .map((call, index) => ({
        id: call.id || `call_${index}`,
        type: "function",
        function: { name: call.name, arguments: call.arguments || "{}" },
      })),
  };
}
