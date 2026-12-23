function makeToolErrorResult(toolUseId, error) {
  return {
    type: "tool_result",
    tool_use_id: toolUseId,
    content: error instanceof Error ? error.message : String(error),
    is_error: true,
  };
}

function formatToolResult(result) {
  const content = result.content.map((block) => {
    if (block.type === "text") {
      return { type: "text", text: block.text };
    }
    if (block.type === "image") {
      if (
        typeof block.data !== "string" ||
        typeof block.mimeType !== "string"
      ) {
        throw new Error("MCP image result is missing data or mimeType");
      }
      return {
        type: "image",
        source: {
          type: "base64",
          media_type: block.mimeType,
          data: block.data,
        },
      };
    }
    return { type: "text", text: JSON.stringify(block) };
  });
  if (result.structuredContent !== undefined) {
    content.push({
      type: "text",
      text: JSON.stringify(result.structuredContent),
    });
  }

  if (content.some((block) => block.type === "image")) return content;
  return content.map((block) => block.text).join("\n");
}

async function executeApprovedToolCalls(toolCalls, context) {
  const { terminal, notify, permissions, signal } = context;
  const results = [];

  for (const toolCall of toolCalls) {
    if (signal.aborted) {
      results.push(
        makeToolErrorResult(
          toolCall.id,
          "Turn interrupted before tool execution.",
        ),
      );
      continue;
    }

    const tool = context.tools.byName.get(toolCall.name);
    if (!tool) {
      results.push(
        makeToolErrorResult(toolCall.id, `Unknown tool: ${toolCall.name}`),
      );
      continue;
    }

    const requiresApproval = tool.requiresApproval !== false;
    if (requiresApproval && permissions.has(tool.name)) {
      terminal.showToolCall(toolCall);
    }
    if (requiresApproval && !permissions.has(tool.name)) {
      notify("Harn is waiting for tool approval.");
      const decision = await terminal.requestToolApproval(toolCall);
      if (decision === "deny") {
        results.push(
          makeToolErrorResult(toolCall.id, "User denied this tool call."),
        );
        continue;
      }
      if (decision === "always") {
        const updatedPermissions = new Set(permissions).add(tool.name);
        try {
          await saveToolPermissions(updatedPermissions);
          permissions.add(tool.name);
        } catch (error) {
          terminal.showError(error);
          results.push(makeToolErrorResult(toolCall.id, error));
          continue;
        }
      }
    }

    if (signal.aborted) {
      results.push(
        makeToolErrorResult(
          toolCall.id,
          "Turn interrupted before tool execution.",
        ),
      );
      continue;
    }

    try {
      const result = await tool.call(toolCall.input);
      results.push({
        type: "tool_result",
        tool_use_id: toolCall.id,
        content: formatToolResult(result),
        ...(result.isError && { is_error: true }),
      });
    } catch (error) {
      if (error?.name === "AbortError" && !signal.aborted) throw error;
      results.push(makeToolErrorResult(toolCall.id, error));
    }
  }

  return results;
}

import { saveToolPermissions } from "./tool-permissions.js";

function refusalMessage(stopDetails) {
  const explanation = stopDetails?.explanation;
  const category = stopDetails?.category;
  const details = [category, explanation].filter(Boolean).join(": ");
  return details
    ? `The model refused to respond (${details}).`
    : "The model refused to respond.";
}

function showUsage(context) {
  context.terminal.showTokenUsage(
    context.contextUsage.tokens,
    context.maxContextTokens,
  );
}

function recordAssistantMessage(context) {
  const { message, messages, terminal } = context;
  messages.push({ role: "assistant", content: message.content });

  const hasText = terminal.showAssistantResponse(message.content);
  const hasNonText = message.content.some((block) => block.type !== "text");
  if (!hasText && !hasNonText) {
    throw new Error("The provider returned an empty response.");
  }

  showUsage(context);
}

function completeTurn(context) {
  // TODO: On an empty end_turn response, send a continuation prompt in a new
  // user message instead of throwing.
  recordAssistantMessage(context);
  context.notify("Assistant response complete.");
  return false;
}

function stopSequenceTurn(context) {
  const stopSequence = context.message.stop_sequence;
  if (typeof stopSequence === "string" && stopSequence.length > 0) {
    context.terminal.showNotice(`Stopped at stop sequence: ${stopSequence}`);
  }
  return completeTurn(context);
}

async function toolUseTurn(context) {
  recordAssistantMessage(context);
  const toolCalls = context.message.content.filter(
    (block) => block.type === "tool_use",
  );
  if (toolCalls.length === 0) {
    context.notify("Assistant response complete.");
    return false;
  }

  const toolResults = await executeApprovedToolCalls(toolCalls, context);
  context.messages.push({ role: "user", content: toolResults });
  context.signal.throwIfAborted();
  return true;
}

function recordTruncatedResponse(context) {
  const { message, messages, terminal } = context;
  const content = message.content.filter(
    (block) => block.type !== "tool_use",
  );
  if (content.length > 0) {
    messages.push({ role: "assistant", content });
  }

  terminal.showAssistantResponse(message.content);
  showUsage(context);
}

function stopWithError(context, errorMessage) {
  recordTruncatedResponse(context);
  context.terminal.showError(new Error(errorMessage));
  context.notify("Assistant response stopped.");
  return false;
}

function pauseTurn(context) {
  recordAssistantMessage(context);
  return true;
}

function refusalTurn(context) {
  // TODO: Retry refused requests on a fallback model.
  return stopWithError(
    context,
    refusalMessage(context.message.stop_details),
  );
}

function maxTokensHandler(context) {
  // TODO: If the last content block is an incomplete tool_use, retry with a
  // higher max_tokens.
  return stopWithError(
    context,
    "The response reached the max_tokens limit and was truncated.",
  );
}

function modelContextWindowExceededHandler(context) {
  return stopWithError(
    context,
    "The response filled the model's context window and was truncated.",
  );
}

function serverTimeoutHandler(context) {
  // TODO: Resume the turn with stop_details.resumption.token when its type is
  // "available" (Anthropic Resumable Messages beta).
  return stopWithError(
    context,
    "The API server timed out and the response was truncated.",
  );
}

function schemaEnforcementFailedHandler(context) {
  showUsage(context);
  context.terminal.showError(
    new Error(
      "The response did not match the strict output schema and was discarded.",
    ),
  );
  context.notify("Assistant response discarded.");
  return false;
}

export const stopReasonHandlers = {
  end_turn: completeTurn,
  stop_sequence: stopSequenceTurn,
  tool_use: toolUseTurn,
  pause_turn: pauseTurn,
  refusal: refusalTurn,
  max_tokens: maxTokensHandler,
  model_context_window_exceeded: modelContextWindowExceededHandler,
  server_timeout: serverTimeoutHandler,
  schema_enforcement_failed: schemaEnforcementFailedHandler,
};

export function handleStopReason(context) {
  const stopReason = context.message?.stop_reason ?? "end_turn";
  const handler = stopReasonHandlers[stopReason];
  if (handler) return handler(context);

  context.terminal.showNotice(`Unknown stop reason: ${stopReason}`);
  return stopReasonHandlers.end_turn(context);
}
