import { clearLine, createInterface, cursorTo } from "node:readline";
import { exit, stdin, stdout } from "node:process";
import { Marked } from "marked";
import { markedTerminal } from "marked-terminal";

const markdownParser = new Marked(markedTerminal({ showSectionPrefix: false }));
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

function sanitize(text) {
  return String(text).replace(CONTROL_CHARS_RE, (char) => {
    return `\\u${char.codePointAt(0).toString(16).padStart(4, "0")}`;
  });
}

function renderMarkdown(markdown) {
  const rendered = markdownParser.parse(sanitize(markdown));
  if (typeof rendered !== "string") {
    throw new Error("Markdown renderer returned an unexpected result");
  }
  return rendered.replace(/\n+$/, "");
}

function formatToolPreview(toolCall) {
  const input = toolCall.input ?? {};
  const lines = [
    `\n${colorize(`Tool call: ${sanitize(toolCall.name)}`, "dim")}`,
  ];

  if (typeof input.path === "string") lines.push(`Path: ${sanitize(input.path)}`);
  if (typeof input.content === "string") {
    lines.push("", sanitize(input.content));
  } else if (Object.keys(input).length > 0) {
    lines.push("", sanitize(JSON.stringify(input, null, 2)));
  }
  return `${lines.join("\n")}\n`;
}

function abortError() {
  const error = new Error("Input interrupted");
  error.name = "AbortError";
  return error;
}

export function createTerminalUI({ input, output }) {
  const interactive = Boolean(input.isTTY && output.isTTY);
  const history = [];
  const steering = [];
  const pendingMessages = [];
  let rl;
  let mode = "idle";
  let promptText;
  let promptVisible = false;
  let idleWaiter;
  let modalWaiter;
  let inputEnded = false;
  let closing = false;
  let turnInterruptHandler;

  function currentPrompt() {
    if (promptText) return promptText;
    return mode === "assistant"
      ? `${colorize("steer>", "cyan")} `
      : `${colorize("you>", "cyan")} `;
  }

  function redrawPrompt() {
    if (!rl || rl.closed) return;
    rl.setPrompt(currentPrompt());
    if (interactive) rl.prompt(true);
    else rl.prompt();
    promptVisible = true;
  }

  function writeAbovePrompt(text) {
    const rendered = text.endsWith("\n") ? text : `${text}\n`;
    if (!rl || rl.closed || !promptVisible) {
      output.write(rendered);
      return;
    }

    if (interactive) {
      cursorTo(output, 0);
      clearLine(output, 0);
      rl.prevRows = 0;
      output.write(`${rendered}\n`);
    } else {
      output.write(`\n${rendered}`);
    }
    redrawPrompt();
  }

  function ensureReadline() {
    if (inputEnded) throw abortError();
    if (rl && !rl.closed) return;

    rl = createInterface({ input, output, history, terminal: interactive });
    rl.on("line", handleLine);
    rl.on("SIGINT", handleSigint);
    rl.on("close", handleClose);
  }

  function handleLine(line) {
    promptVisible = false;
    if (modalWaiter) {
      const waiter = modalWaiter;
      modalWaiter = undefined;
      if (rl.history?.[0] === line) rl.history.shift();
      finishModal(waiter);
      waiter.resolve(line);
      redrawPrompt();
      return;
    }

    if (mode === "assistant") {
      if (line.trim()) steering.push(line.trim());
      redrawPrompt();
      return;
    }

    if (idleWaiter) {
      const waiter = idleWaiter;
      idleWaiter = undefined;
      waiter.resolve(line);
      return;
    }

    pendingMessages.push(line.trim());
    redrawPrompt();
  }

  function handleSigint() {
    if (turnInterruptHandler) {
      const waiter = modalWaiter;
      if (waiter) {
        modalWaiter = undefined;
        finishModal(waiter);
        waiter.reject(abortError());
      }
      turnInterruptHandler();
      return;
    }

    const isModal = Boolean(modalWaiter);
    const waiter = modalWaiter ?? idleWaiter;
    if (waiter) {
      modalWaiter = undefined;
      idleWaiter = undefined;
      if (isModal) finishModal(waiter);
      waiter.reject(abortError());
      redrawPrompt();
      return;
    }
    exit(130);
  }

  function handleClose() {
    if (closing) return;
    inputEnded = true;
    const error = abortError();
    idleWaiter?.reject(error);
    modalWaiter?.reject(error);
    idleWaiter = undefined;
    modalWaiter = undefined;
  }

  function finishModal(waiter) {
    mode = waiter.mode;
    promptText = waiter.prompt;
    rl.line = waiter.line;
    rl.cursor = waiter.cursor;
  }

  function askWithInterrupt(text, nextMode) {
    ensureReadline();
    if (modalWaiter) throw new Error("A terminal question is already active");

    const waiter = {
      mode,
      prompt: promptText,
      line: rl.line,
      cursor: rl.cursor,
    };
    mode = nextMode;
    promptText = text;
    rl.line = "";
    rl.cursor = 0;

    return new Promise((resolve, reject) => {
      modalWaiter = { ...waiter, resolve, reject };
      redrawPrompt();
    });
  }

  async function readUserMessage() {
    if (steering.length) return steering.splice(0).join("\n");
    if (pendingMessages.length) return pendingMessages.shift();

    ensureReadline();
    if (idleWaiter) throw new Error("A user message is already being read");
    mode = "idle";
    return new Promise((resolve, reject) => {
      idleWaiter = { resolve, reject };
      redrawPrompt();
    });
  }

  async function askUser(question, options = []) {
    const lines = [`\n${colorize("ai>", "green")} asks: ${sanitize(question)}`];
    if (options.length) {
      lines.push(...options.map((option, i) => `  ${i + 1}. ${sanitize(option)}`));
    }
    writeAbovePrompt(`${lines.join("\n")}\n`);

    const prompt = options.length
      ? "Your answer (number or text): "
      : "Your answer: ";
    const answer = (await askWithInterrupt(prompt, "ask_user")).trim();
    const selected = Number(answer) - 1;
    return /^\d+$/.test(answer) && selected >= 0 && selected < options.length
      ? options[selected]
      : answer;
  }

  async function requestToolApproval(toolCall) {
    showToolCall(toolCall);
    try {
      const answer = (
        await askWithInterrupt(
          "Approve this call? [y] once / [a] always / [N] no ",
          "approval",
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

  function showToolCall(toolCall) {
    writeAbovePrompt(formatToolPreview(toolCall));
  }

  function showToolPermissions(toolNames) {
    const names = [...toolNames].sort();
    const lines = names.length
      ? ["Remembered tool permissions:", ...names.map((name) => `  ${name}`)]
      : ["No remembered tool permissions."];
    writeAbovePrompt(`${lines.map((line) => colorize(sanitize(line), "dim")).join("\n")}\n`);
  }

  function showToolPermissionMessage(message) {
    writeAbovePrompt(`${colorize(sanitize(message), "dim")}\n`);
  }

  function showThinking() {
    writeAbovePrompt(`${colorize("  thinking...", "dim")}\n`);
  }

  function showTokenUsage(tokensUsed, maxTokens) {
    const used = Number.isSafeInteger(tokensUsed)
      ? tokensUsed.toLocaleString()
      : "unavailable";
    writeAbovePrompt(
      `${colorize(`  context tokens: ${used} / ${maxTokens.toLocaleString()}`, "dim")}\n`,
    );
  }

  function startAssistantProgress() {
    ensureReadline();
    mode = "assistant";
    redrawPrompt();
  }

  function updateAssistantProgress() {}

  function showAssistantResponse(content) {
    const markdown = content
      .filter((block) => block.type === "text")
      .map((block) => block.text)
      .join("");
    if (!markdown.trim()) return false;
    writeAbovePrompt(
      `${colorize("ai>", "green")} ${renderMarkdown(markdown)}\n`,
    );
    return true;
  }

  function clearAssistantProgress() {
    if (mode === "assistant") mode = "idle";
    redrawPrompt();
  }

  function showError(error) {
    const message = error instanceof Error ? error.message : String(error);
    writeAbovePrompt(`${colorize(`  error: ${message}`, "dim")}\n`);
  }

  function takeSteeringMessages() {
    return steering.splice(0);
  }

  function setTurnInterruptHandler(handler) {
    if (handler !== undefined && typeof handler !== "function") {
      throw new TypeError("Turn interrupt handler must be a function");
    }
    turnInterruptHandler = handler;
  }

  function showTurnInterrupted() {
    writeAbovePrompt(`${colorize("  turn interrupted", "dim")}\n`);
  }

  function close() {
    if (closing) return;
    closing = true;
    modalWaiter?.reject(abortError());
    idleWaiter?.reject(abortError());
    if (rl && !rl.closed) rl.close();
  }

  return {
    askUser,
    clearAssistantProgress,
    close,
    readUserMessage,
    requestToolApproval,
    showAssistantResponse,
    showError,
    showThinking,
    showTurnInterrupted,
    showTokenUsage,
    showToolCall,
    showToolPermissionMessage,
    showToolPermissions,
    startAssistantProgress,
    setTurnInterruptHandler,
    takeSteeringMessages,
    updateAssistantProgress,
  };
}

const terminal = createTerminalUI({ input: stdin, output: stdout });

export const {
  askUser,
  clearAssistantProgress,
  close,
  readUserMessage,
  requestToolApproval,
  showAssistantResponse,
  showError,
  showThinking,
  showTurnInterrupted,
  showTokenUsage,
  showToolCall,
  showToolPermissionMessage,
  showToolPermissions,
  startAssistantProgress,
  setTurnInterruptHandler,
  takeSteeringMessages,
  updateAssistantProgress,
} = terminal;
