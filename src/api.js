import { client } from "./client.js";
import { config } from "./config.js";

export function sendMessage({
  messages,
  tools = [],
  model = config.DEFAULT_MODEL,
  system = config.DEFAULT_SYSTEM_PROMPT,
  stopSequences,
  signal,
} = {}) {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new Error("sendMessage requires a non-empty messages array");
  }

  return client.messages.stream(
    {
      model,
      max_tokens: 1024,
      messages,
      tools,
      ...(system && { system }),
      ...(stopSequences && { stop_sequences: stopSequences }),
    },
    signal ? { signal } : undefined,
  );
}
