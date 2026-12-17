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

export async function sendMessage(text, model = MODEL.HAIKU) {
  const clean = typeof text === "string" ? text.trim() : "";
  if (!clean) {
    throw new Error("sendMessage requires non-empty text");
  }

  const client = new Anthropic();
  const msg = await client.messages.create({
    model,
    max_tokens: 1024,
    messages: [{ role: "user", content: clean }],
  });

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

  const rl = readline.createInterface({ input, output });
  const userMsg = (await rl.question(`\n${CYAN}you>${RESET} `)).trim();
  rl.close();

  if (!userMsg) return;

  output.write(`${DIM}  thinking...${RESET}\n`);

  const reply = await sendMessage(userMsg);

  output.write(`${GREEN}ai>${RESET} ${reply}\n`);
}

const isMain = argv[1] && import.meta.url === pathToFileURL(argv[1]).href;
if (isMain) {
  await main();
}
