import readline from "node:readline/promises";
import { stdin as input, stdout as output, argv } from "node:process";
import { pathToFileURL } from "node:url";
import { sendMessage } from "./api.js";
import { executeTool } from "./tools.js";

// ---------- Terminal presentation layer (only runs when executed directly) ----------

const CYAN = "\x1b[1;36m";
const GREEN = "\x1b[1;32m";
const DIM = "\x1b[90m";
const RESET = "\x1b[0m";

async function main() {
  const messages = [];
  for (;;) {
    try {
      await runOnce(messages);
    } catch (err) {
      if (err?.name === "AbortError") return;
      output.write(`${DIM}  error: ${err.message}${RESET}\n`);
    }
  }
}

async function runOnce(messages) {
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

  messages.push({ role: "user", content: userMsg });
  output.write(`${DIM}  thinking...${RESET}\n`);
  output.write(`${GREEN}ai>${RESET} `);

  try {
    while (true) {
      const stream = sendMessage({ messages });
      stream.on("text", (text) => output.write(text));
      const message = await stream.finalMessage();
      messages.push({ role: "assistant", content: message.content });

      const toolCalls = message.content.filter(
        (block) => block.type === "tool_use",
      );
      if (toolCalls.length === 0) break;

      const results = [];
      for (const toolCall of toolCalls) {
        if (!(await requestToolApproval(toolCall))) {
          results.push({
            type: "tool_result",
            tool_use_id: toolCall.id,
            content: "User denied this tool call.",
            is_error: true,
          });
          continue;
        }

        try {
          const content = await executeTool(toolCall.name, toolCall.input);
          results.push({
            type: "tool_result",
            tool_use_id: toolCall.id,
            content,
          });
        } catch (error) {
          results.push({
            type: "tool_result",
            tool_use_id: toolCall.id,
            content: error instanceof Error ? error.message : String(error),
            is_error: true,
          });
        }
      }
      messages.push({ role: "user", content: results });
    }
  } finally {
    output.write("\n");
  }
}

async function requestToolApproval(toolCall) {
  const rl = readline.createInterface({ input, output });
  const controller = new AbortController();
  rl.on("SIGINT", () => controller.abort());

  const safeText = (value) =>
    String(value).replace(
      /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g,
      (char) => `\\u${char.codePointAt(0).toString(16).padStart(4, "0")}`,
    );

  output.write(`\n${DIM}Tool call: ${safeText(toolCall.name)}${RESET}\n`);
  output.write(`Path: ${safeText(toolCall.input.path)}\n\n`);
  output.write(`${safeText(toolCall.input.content)}\n`);

  try {
    const answer = await rl.question("Approve this tool call? [y/N] ", {
      signal: controller.signal,
    });
    return answer.trim().toLowerCase() === "y";
  } catch (error) {
    if (error?.name === "AbortError") return false;
    throw error;
  } finally {
    rl.close();
  }
}

const isMain = argv[1] && import.meta.url === pathToFileURL(argv[1]).href;
if (isMain) {
  await main();
}
