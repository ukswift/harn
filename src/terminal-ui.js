import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

const ANSI = {
  cyan: "\x1b[1;36m",
  green: "\x1b[1;32m",
  dim: "\x1b[90m",
  reset: "\x1b[0m",
};

const CONTROL_CHARS_RE =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;

function colorize(text, color) {
  return `${ANSI[color]}${text}${ANSI.reset}`;
}

function formatUserPrompt() {
  return `\n${colorize("you>", "cyan")} `;
}

function formatAssistantLabel() {
  return `${colorize("ai>", "green")} `;
}

function formatDimLine(text) {
  return `${colorize(text, "dim")}\n`;
}

function sanitizeTerminalText(value) {
  return String(value).replace(CONTROL_CHARS_RE, (char) => {
    const hex = char.codePointAt(0).toString(16).padStart(4, "0");
    return `\\u${hex}`;
  });
}

function formatToolPreview(toolCall) {
  const toolInput = toolCall.input ?? {};
  const toolName = sanitizeTerminalText(toolCall.name);
  const heading = colorize(`Tool call: ${toolName}`, "dim");
  const lines = [`\n${heading}`];

  if (typeof toolInput.path === "string") {
    lines.push(`Path: ${sanitizeTerminalText(toolInput.path)}`);
  }
  if (typeof toolInput.content === "string") {
    lines.push("", sanitizeTerminalText(toolInput.content));
  } else if (Object.keys(toolInput).length > 0) {
    lines.push(
      "",
      sanitizeTerminalText(JSON.stringify(toolInput, null, 2)),
    );
  }

  return `${lines.join("\n")}\n`;
}

async function askWithInterrupt(promptText) {
  const rl = readline.createInterface({ input, output });
  const controller = new AbortController();
  const onSigint = () => controller.abort();

  rl.on("SIGINT", onSigint);
  try {
    return await rl.question(promptText, { signal: controller.signal });
  } finally {
    rl.removeListener("SIGINT", onSigint);
    rl.close();
  }
}

export async function readUserMessage() {
  return (await askWithInterrupt(formatUserPrompt())).trim();
}

export async function requestToolApproval(toolCall) {
  output.write(formatToolPreview(toolCall));

  try {
    const answer = await askWithInterrupt("Approve this tool call? [y/N] ");
    return answer.trim().toLowerCase() === "y";
  } catch (error) {
    if (error?.name === "AbortError") return false;
    throw error;
  }
}

export function showThinking() {
  output.write(formatDimLine("  thinking..."));
}

export function showAssistantLabel() {
  output.write(formatAssistantLabel());
}

export function showAssistantText(text) {
  output.write(text);
}

export function showError(error) {
  const message = error instanceof Error ? error.message : String(error);
  output.write(formatDimLine(`  error: ${message}`));
}

export function finishAssistantResponse() {
  output.write("\n");
}
