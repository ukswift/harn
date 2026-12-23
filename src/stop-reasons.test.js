import assert from "node:assert/strict";
import test from "node:test";
import { handleStopReason } from "./stop-reasons.js";

function createContext(message, overrides = {}) {
  const calls = [];
  const notifications = [];
  const messages = [];
  const toolResults = [];

  const terminal = {
    showAssistantResponse(content) {
      calls.push(["response", content]);
      return content.some(
        (block) => block.type === "text" && block.text.trim().length > 0,
      );
    },
    showTokenUsage(tokens, maxTokens) {
      calls.push(["usage", tokens, maxTokens]);
    },
    showError(error) {
      calls.push(["error", error instanceof Error ? error.message : String(error)]);
    },
    showNotice(text) {
      calls.push(["notice", text]);
    },
    showToolCall(toolCall) {
      calls.push(["tool", toolCall]);
    },
    async requestToolApproval() {
      return "approve";
    },
  };

  const context = {
    message,
    messages,
    terminal,
    contextUsage: { tokens: 12 },
    maxContextTokens: 1000,
    notify: (text) => notifications.push(text),
    tools: {
      byName: new Map([
        [
          "read",
          {
            name: "read",
            requiresApproval: false,
            call: async () => {
              toolResults.push("called");
              return { content: [{ type: "text", text: "file contents" }] };
            },
          },
        ],
      ]),
    },
    permissions: new Set(),
    signal: new AbortController().signal,
    calls,
    notifications,
    toolResults,
    ...overrides,
  };

  return context;
}

test("completes end_turn responses normally", async () => {
  const context = createContext({
    stop_reason: "end_turn",
    content: [{ type: "text", text: "Done" }],
  });

  assert.equal(await handleStopReason(context), false);
  assert.deepEqual(context.messages, [
    { role: "assistant", content: [{ type: "text", text: "Done" }] },
  ]);
  assert.deepEqual(context.notifications, ["Assistant response complete."]);
});

test("displays the matched stop_sequence and completes the turn", async () => {
  const context = createContext({
    stop_reason: "stop_sequence",
    stop_sequence: "END",
    content: [{ type: "text", text: "Partial" }],
  });

  assert.equal(await handleStopReason(context), false);
  assert.ok(
    context.calls.some(
      ([kind, text]) => kind === "notice" && /END/.test(text),
    ),
  );
  assert.deepEqual(context.messages, [
    { role: "assistant", content: [{ type: "text", text: "Partial" }] },
  ]);
  assert.deepEqual(context.notifications, ["Assistant response complete."]);
});

test("runs tools and continues on tool_use", async () => {
  const toolUse = { type: "tool_use", id: "1", name: "read", input: {} };
  const context = createContext({
    stop_reason: "tool_use",
    content: [toolUse],
  });

  assert.equal(await handleStopReason(context), true);
  assert.deepEqual(context.toolResults, ["called"]);
  assert.deepEqual(context.messages, [
    { role: "assistant", content: [toolUse] },
    {
      role: "user",
      content: [
        {
          type: "tool_result",
          tool_use_id: "1",
          content: "file contents",
        },
      ],
    },
  ]);
  assert.deepEqual(context.notifications, []);
});

test("resumes pause_turn without executing tools", async () => {
  const context = createContext({
    stop_reason: "pause_turn",
    content: [{ type: "text", text: "Working" }],
  });

  assert.equal(await handleStopReason(context), true);
  assert.equal(context.messages.length, 1);
  assert.deepEqual(context.toolResults, []);
});

test("stops truncated responses and drops tool_use blocks", async () => {
  for (const stop_reason of [
    "max_tokens",
    "model_context_window_exceeded",
    "server_timeout",
  ]) {
    const context = createContext({
      stop_reason,
      content: [
        { type: "text", text: "partial" },
        { type: "tool_use", id: "1", name: "read", input: {} },
      ],
    });

    assert.equal(await handleStopReason(context), false);
    assert.deepEqual(context.messages, [
      { role: "assistant", content: [{ type: "text", text: "partial" }] },
    ]);
    assert.ok(context.calls.some(([kind]) => kind === "error"));
  }
});

test("stops refusal responses with stop_details", async () => {
  const context = createContext({
    stop_reason: "refusal",
    content: [{ type: "text", text: "I can't help with that." }],
    stop_details: { category: "cyber", explanation: "Unsafe request" },
  });

  assert.equal(await handleStopReason(context), false);
  const error = context.calls.find(([kind]) => kind === "error")[1];
  assert.match(error, /cyber/);
  assert.match(error, /Unsafe request/);
});

test("discards schema_enforcement_failed responses", async () => {
  const context = createContext({
    stop_reason: "schema_enforcement_failed",
    content: [{ type: "tool_use", id: "1", name: "read", input: {} }],
  });

  assert.equal(await handleStopReason(context), false);
  assert.deepEqual(context.messages, []);
  assert.deepEqual(context.toolResults, []);
  assert.deepEqual(context.notifications, ["Assistant response discarded."]);
});

test("warns for unknown stop reasons and completes normally", async () => {
  const context = createContext({
    stop_reason: "something_new",
    content: [{ type: "text", text: "Hi" }],
  });

  assert.equal(await handleStopReason(context), false);
  assert.ok(
    context.calls.some(
      ([kind, text]) => kind === "notice" && /something_new/.test(text),
    ),
  );
  assert.deepEqual(context.notifications, ["Assistant response complete."]);
});
