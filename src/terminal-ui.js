import readline from "node:readline/promises";
import { clearLine, cursorTo } from "node:readline";
import { stdin as input, stdout as output } from "node:process";
import { Marked } from "marked";
import { markedTerminal } from "marked-terminal";
import { config } from "./config.js";

const markdownParser = new Marked(markedTerminal({ showSectionPrefix: false }));

const ANSI = {
  cyan: "\x1b[1;36m",
  green: "\x1b[1;32m",
  dim: "\x1b[90m",
  reset: "\x1b[0m",
};

const CONTROL_CHARS_RE =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;
let assistantCharactersReceived = 0;
let assistantProgressVisible = false;
let userMessageHistory = [];

function colorize(text, color) {
  return `${ANSI[color]}${text}${ANSI.reset}`;
}

function formatUserPrompt() {
  return `\n${colorize("you>", "cyan")} `;
}

function formatAssistantLabel() {
  return `${colorize("ai>", "green")} `;
}

function clearCurrentLine() {
  cursorTo(output, 0);
  clearLine(output, 0);
}

function writeAssistantProgress() {
  const count = assistantCharactersReceived.toLocaleString();
  clearCurrentLine();
  output.write(`${formatAssistantLabel()}${count} chars received`);
  assistantProgressVisible = true;
}

function formatDimLine(text) {
  return `${colorize(text, "dim")}\n`;
}

export function notify() {
  if (config.TERMINAL_BELL && output.isTTY) output.write("\u0007");
}

function sanitizeTerminalText(value) {
  return String(value).replace(CONTROL_CHARS_RE, (char) => {
    const hex = char.codePointAt(0).toString(16).padStart(4, "0");
    return `\\u${hex}`;
  });
}

function renderMarkdown(markdown) {
  const rendered = markdownParser.parse(sanitizeTerminalText(markdown));
  if (typeof rendered !== "string") {
    throw new Error("Markdown renderer returned an unexpected result");
  }
  return rendered.replace(/\n+$/, "");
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
    lines.push("", sanitizeTerminalText(JSON.stringify(toolInput, null, 2)));
  }

  return `${lines.join("\n")}\n`;
}

async function askWithInterrupt(promptText, history = []) {
  const rl = readline.createInterface({ input, output, history });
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
  return (
    await askWithInterrupt(formatUserPrompt(), userMessageHistory)
  ).trim();
}

export async function askUser(question, options = []) {
  const lines = [
    `\n${formatAssistantLabel()}asks: ${sanitizeTerminalText(question)}`,
  ];
  if (options.length > 0) {
    lines.push(
      ...options.map(
        (option, index) => `  ${index + 1}. ${sanitizeTerminalText(option)}`,
      ),
    );
  }
  output.write(`${lines.join("\n")}\n`);

  notify();
  const prompt =
    options.length > 0 ? "Your answer (number or text): " : "Your answer: ";
  const answer = (await askWithInterrupt(prompt)).trim();
  const selectedOption = Number(answer) - 1;
  if (
    options.length > 0 &&
    /^\d+$/.test(answer) &&
    selectedOption >= 0 &&
    selectedOption < options.length
  ) {
    return options[selectedOption];
  }
  return answer;
}

export function showToolCall(toolCall) {
  output.write(formatToolPreview(toolCall));
}

export async function requestToolApproval(toolCall) {
  showToolCall(toolCall);
  notify();

  try {
    const answer = (
      await askWithInterrupt(
        "Approve this call? [y] once / [a] always / [N] no ",
      )
    )
      .trim()
      .toLowerCase();
    if (answer === "y") return "once";
    if (answer === "a") return "always";
    return "deny";
  } catch (error) {
    if (error?.name === "AbortError") return "deny";
    throw error;
  }
}

export function showToolPermissions(toolNames) {
  const names = [...toolNames].sort();
  const lines = names.length
    ? ["Remembered tool permissions:", ...names.map((name) => `  ${name}`)]
    : ["No remembered tool permissions."];
  output.write(
    lines.map((line) => formatDimLine(sanitizeTerminalText(line))).join(""),
  );
}

export function showToolPermissionMessage(message) {
  output.write(formatDimLine(sanitizeTerminalText(message)));
}

export function showThinking() {
  output.write(formatDimLine("  thinking..."));
}

export function showTokenUsage(tokensUsed, maxTokens) {
  const used = Number.isSafeInteger(tokensUsed)
    ? tokensUsed.toLocaleString()
    : "unavailable";
  output.write(
    formatDimLine(`  context tokens: ${used} / ${maxTokens.toLocaleString()}`),
  );
}

export function startAssistantProgress() {
  assistantCharactersReceived = 0;
  writeAssistantProgress();
}

export function updateAssistantProgress(text) {
  assistantCharactersReceived += text.length;
  writeAssistantProgress();
}

export function showAssistantResponse(content) {
  const markdown = content
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("");

  if (assistantProgressVisible) {
    clearCurrentLine();
    assistantProgressVisible = false;
  }
  if (!markdown.trim()) return false;

  output.write(`${formatAssistantLabel()}${renderMarkdown(markdown)}\n`);
  return true;
}

export function clearAssistantProgress() {
  if (!assistantProgressVisible) return;

  clearCurrentLine();
  assistantProgressVisible = false;
  output.write("\n");
}

export function showError(error) {
  const message = error instanceof Error ? error.message : String(error);
  output.write(formatDimLine(`  error: ${message}`));
}
