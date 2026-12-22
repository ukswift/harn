import assert from "node:assert/strict";
import { PassThrough, Writable } from "node:stream";
import test from "node:test";
import { createTerminalUI } from "./terminal-ui.js";

function createTestTerminal(t, { interactive = false } = {}) {
  const input = new PassThrough();
  const outputChunks = [];
  const output = new Writable({
    write(chunk, _encoding, callback) {
      outputChunks.push(chunk.toString());
      callback();
    },
  });
  input.isTTY = interactive;
  output.isTTY = interactive;
  input.setRawMode = () => {};
  const terminal = createTerminalUI({ input, output });
  t.after(() => terminal.close());
  return { getOutput: () => outputChunks.join(""), input, terminal };
}

function nextTurn() {
  return new Promise((resolve) => setImmediate(resolve));
}

function press(input, char, name = char) {
  input.emit("keypress", char, { name, sequence: char });
}

test("@ opens a filtered file picker and inserts the selected path", async (t) => {
  const { getOutput, input, terminal } = createTestTerminal(t, {
    interactive: true,
  });
  const message = terminal.readUserMessage();

  press(input, "@");
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.match(getOutput(), /@ files \(\d+ matches\)/);

  for (const char of "src/terminal-ui.test.js") press(input, char);
  press(input, "\r", "return");
  await nextTurn();

  for (const char of " summarize") press(input, char);
  press(input, "\r", "return");

  assert.equal(await message, '@"src/terminal-ui.test.js" summarize');
});

test("@ picker selects the next filtered file with the down arrow", async (t) => {
  const { input, terminal } = createTestTerminal(t, { interactive: true });
  const message = terminal.readUserMessage();

  press(input, "@");
  await new Promise((resolve) => setTimeout(resolve, 20));
  for (const char of "src/") press(input, char);
  press(input, "\u001b[B", "down");
  press(input, "\r", "return");
  await nextTurn();

  for (const char of " inspect") press(input, char);
  press(input, "\r", "return");

  assert.equal(await message, '@"src/client.js" inspect');
});

test("assistant-time input is queued for the next model request", async (t) => {
  const { input, terminal } = createTestTerminal(t);

  terminal.startAssistantProgress();
  input.write("use a shorter answer\n");
  await nextTurn();

  assert.deepEqual(terminal.takeSteeringMessages(), ["use a shorter answer"]);
});

test("queued steering becomes the next user message after a completed turn", async (t) => {
  const { input, terminal } = createTestTerminal(t);

  terminal.startAssistantProgress();
  input.write("also explain the tradeoff\n");
  await nextTurn();
  terminal.clearAssistantProgress();

  assert.equal(await terminal.readUserMessage(), "also explain the tradeoff");
});

test("ask_user answers are not captured as steering", async (t) => {
  const { input, terminal } = createTestTerminal(t);

  terminal.startAssistantProgress();
  const answer = terminal.askUser("Which option?", ["first", "second"]);
  input.write("2\n");

  assert.equal(await answer, "second");
  assert.deepEqual(terminal.takeSteeringMessages(), []);
});

test("Ctrl+C interrupts an active turn without closing the terminal", async (t) => {
  const { input, terminal } = createTestTerminal(t, { interactive: true });
  let interrupted = false;

  terminal.setTurnInterruptHandler(() => {
    interrupted = true;
  });
  terminal.startAssistantProgress();
  input.emit("keypress", "\u0003", { ctrl: true, name: "c" });

  assert.equal(interrupted, true);
  input.write("still here\n");
  await nextTurn();
  assert.deepEqual(terminal.takeSteeringMessages(), ["still here"]);
});

test("Ctrl+C interrupts an active turn while waiting for a modal answer", async (t) => {
  const { input, terminal } = createTestTerminal(t, { interactive: true });
  let interrupted = false;

  terminal.startAssistantProgress();
  terminal.setTurnInterruptHandler(() => {
    interrupted = true;
  });
  const answer = terminal.askUser("Which option?");
  input.emit("keypress", "\u0003", { ctrl: true, name: "c" });

  await assert.rejects(answer, { name: "AbortError" });
  assert.equal(interrupted, true);
});

test("Ctrl+C cancels the idle prompt", async (t) => {
  const { input, terminal } = createTestTerminal(t, { interactive: true });

  const message = terminal.readUserMessage();
  input.emit("keypress", "\u0003", { ctrl: true, name: "c" });

  await assert.rejects(message, { name: "AbortError" });
});

test("end of input aborts a waiting user prompt", async (t) => {
  const { input, terminal } = createTestTerminal(t);

  const message = terminal.readUserMessage();
  input.end();

  await assert.rejects(message, { name: "AbortError" });
});
