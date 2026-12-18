import readline from "node:readline/promises";
import { stdin as input, stdout as output, argv } from "node:process";
import { pathToFileURL } from "node:url";
import Anthropic from "@anthropic-ai/sdk";

// ---------- Core (no terminal I/O; importable by desktop, web, etc.) ----------

export const MODEL = {
  FABLE: "claude-fable-5-1",
  OPUS: "claude-opus-5-5",
  SONNET: "claude-sonnet-5",
  HAIKU: "claude-haiku-4-5",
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
export async function sendMessage(text, model = MODEL.HAIKU) {
  const cleanMsg = typeof text === "string" ? text.trim() : "";
  if (!cleanMsg) {
    throw new Error("sendMessage requires non-empty text");
  }
  messages.push({ role: "user", content: cleanMsg });

  const client = new Anthropic();
  const msg = await client.messages.create({
    model,
    max_tokens: 1024,
    messages: messages,
    system: systemPrompt,
  });

  messages.push({ role: "assistant", content: msg.content });
  return msg.content
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("");
}

// ---------- Terminal presentation layer (only runs when executed directly) ----------

const CYAN = "\x1b[1;36m";
const GREEN = "\x1b[1;32m";
const DIM = "\x1b[90m";
const RESET = "\x1b[0m";

async function main() {
  try {
    process.loadEnvFile(".env.local");
  } catch {}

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

  const reply = await sendMessage(userMsg);

  output.write(`${GREEN}ai>${RESET} ${reply}\n`);
}

const isMain = argv[1] && import.meta.url === pathToFileURL(argv[1]).href;
if (isMain) {
  await main();
}
