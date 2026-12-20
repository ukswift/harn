import { argv } from "node:process";
import { pathToFileURL } from "node:url";
import { sendMessage } from "./api.js";
import { executeTool } from "./tools.js";
import * as terminal from "./terminal-ui.js";

function makeToolErrorResult(toolUseId, error) {
  return {
    type: "tool_result",
    tool_use_id: toolUseId,
    content: error instanceof Error ? error.message : String(error),
    is_error: true,
  };
}

async function executeApprovedToolCalls(toolCalls) {
  const results = [];

  for (const toolCall of toolCalls) {
    if (!(await terminal.requestToolApproval(toolCall))) {
      results.push(
        makeToolErrorResult(toolCall.id, "User denied this tool call."),
      );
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
      results.push(makeToolErrorResult(toolCall.id, error));
    }
  }

  return results;
}

async function continueConversation(messages) {
  while (true) {
    terminal.startAssistantProgress();
    const stream = sendMessage({ messages });
    stream.on("text", terminal.updateAssistantProgress);

    const message = await stream.finalMessage();
    messages.push({ role: "assistant", content: message.content });

    const toolCalls = message.content.filter(
      (block) => block.type === "tool_use",
    );
    const hasText = terminal.showAssistantResponse(message.content);
    if (!hasText && toolCalls.length === 0) {
      throw new Error("The provider returned an empty response.");
    }

    if (toolCalls.length === 0) return;

    const toolResults = await executeApprovedToolCalls(toolCalls);
    messages.push({ role: "user", content: toolResults });
  }
}

async function runTurn(messages) {
  const userMessage = await terminal.readUserMessage();
  if (!userMessage) return;

  messages.push({ role: "user", content: userMessage });
  terminal.showThinking();

  try {
    await continueConversation(messages);
  } finally {
    terminal.clearAssistantProgress();
  }
}

async function main() {
  const messages = [];

  for (;;) {
    try {
      await runTurn(messages);
    } catch (error) {
      if (error?.name === "AbortError") return;
      terminal.showError(error);
    }
  }
}

const isMain = argv[1] && import.meta.url === pathToFileURL(argv[1]).href;
if (isMain) {
  await main();
}
