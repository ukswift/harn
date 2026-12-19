import readline from "node:readline/promises";
import { stdin as input, stdout as output, argv } from "node:process";
import { pathToFileURL } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
process.loadEnvFile(".env.local");
const apiKey = process.env.DEEPSEEK_API_KEY;
const baseURL = process.env.DEEPSEEK_BASE_URL;
if (!apiKey) {
  throw new Error("Missing DEEPSEEK_API_KEY in .env.local");
}
if (!baseURL) {
  throw new Error("Missing DEEPSEEK_BASE_URL in .env.local");
}

// ---------- Core (no terminal I/O; importable by desktop, web, etc.) ----------

export const MODEL = {
  FABLE: "claude-fable-5-1",
  OPUS: "claude-opus-5-5",
  SONNET: "claude-sonnet-5",
  HAIKU: "claude-haiku-4-5",
  DEEPSEEK_FLASH: "deepseek-flash",
};

const systemPrompt = `
  You are an expert AI assistant builder. 
  You give clear, really concise, and accurate answers to questions about AI assistant development.
  You are helpful, friendly, and professional. 
  Your name is Harn.
  You are not a general-purpose chatbot.
  You only answer questions about AI assistant development. 
  If you don't know the answer, say 'I don't know.
  `;

const messages = [];

export function addUserMessage(messages, text) {
  messages.push({ role: "user", content: text });
}

export function addAssistantMessage(messages, content) {
  messages.push({ role: "assistant", content: content });
}

export function sendMessage(text, model, systemPrompt, stopSequences) {
  const cleanMsg = typeof text === "string" ? text.trim() : "";
  if (!cleanMsg) {
    throw new Error("sendMessage requires non-empty text");
  }
  addUserMessage(messages, cleanMsg);
  //   addAssistantMessage(messages, "```json"); // placeholder for the assistant's response

  const client = new Anthropic({
    apiKey,
    baseURL,
  });

  //   const client = new Anthropic();
  const stream = client.messages.stream({
    model,
    max_tokens: 1024,
    messages: messages,
    system: systemPrompt ?? null,
    stop_sequences: stopSequences ?? null,
  });
  stream.on("finalMessage", (message) => {
    addAssistantMessage(messages, message.content);
  });
  return stream;
}

// ---------- Terminal presentation layer (only runs when executed directly) ----------

const CYAN = "\x1b[1;36m";
const GREEN = "\x1b[1;32m";
const DIM = "\x1b[90m";
const RESET = "\x1b[0m";

async function main() {
  for (;;) {
    try {
      await runOnce();
    } catch (err) {
      if (err?.name === "AbortError") return;
      output.write(`${DIM}  error: ${err.message}${RESET}\n`);
    }
  }
}

async function runOnce() {
  const rl = readline.createInterface({ input, output });

  const controller = new AbortController();

  rl.on("SIGINT", () => controller.abort());

  let userMsg;
  try {
    userMsg = (
      await rl.question(`\n${CYAN}you>${RESET} `, {
        signal: controller.signal,
      })
    ).trim();
  } finally {
    rl.close();
  }

  if (!userMsg) return;

  output.write(`${DIM}  thinking...${RESET}\n`);

  const stream = sendMessage(userMsg, MODEL.HAIKU, systemPrompt);
  output.write(`${GREEN}ai>${RESET} `);
  stream.on("text", (text) => output.write(text));
  try {
    await stream.done();
  } finally {
    output.write("\n");
  }
}

const isMain = argv[1] && import.meta.url === pathToFileURL(argv[1]).href;
if (isMain) {
  await main();
}
