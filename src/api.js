import { client } from "./client.js";
import { config } from "./config.js";
import { writeCodeTool } from "./tools.js";

export function sendMessage({
  messages,
  model = config.DEFAULT_MODEL,
  system = config.DEFAULT_SYSTEM_PROMPT,
  stopSequences,
} = {}) {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new Error("sendMessage requires a non-empty messages array");
  }

  return client.messages.stream({
    model,
    max_tokens: 1024,
    messages,
    tools: [writeCodeTool],
    ...(system && { system }),
    ...(stopSequences && { stop_sequences: stopSequences }),
  });
}
