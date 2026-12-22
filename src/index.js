import { argv } from "node:process";
import { pathToFileURL } from "node:url";
import { sendMessage } from "./api.js";
import { config } from "./config.js";
import { connectMcpServers, discoverMcpTools } from "./mcp.js";
import { notify } from "./notifications.js";
import { attachResources } from "./resources.js";
import {
  loadToolPermissions,
  saveToolPermissions,
} from "./tool-permissions.js";
import { loadBuiltinTools } from "./tools.js";
import * as terminal from "./terminal-ui.js";

async function discoverTools(mcpClients) {
  const tools = [
    ...loadBuiltinTools(),
    ...(await discoverMcpTools(mcpClients)),
  ];
  const names = new Set();

  for (const tool of tools) {
    if (names.has(tool.name)) {
      throw new Error(`Duplicate tool name: ${tool.name}`);
    }
    names.add(tool.name);
  }

  return tools;
}

function makeToolErrorResult(toolUseId, error) {
  return {
    type: "tool_result",
    tool_use_id: toolUseId,
    content: error instanceof Error ? error.message : String(error),
    is_error: true,
  };
}

async function appendSteering(messages, steeringMessages) {
  const steering = `Additional user direction:\n${steeringMessages.join("\n")}`;
  const content = await attachResources(steering);
  const blocks =
    typeof content === "string" ? [{ type: "text", text: content }] : content;
  const lastMessage = messages.at(-1);

  if (lastMessage?.role !== "user") {
    messages.push({ role: "user", content: blocks });
  } else if (typeof lastMessage.content === "string") {
    lastMessage.content = [
      { type: "text", text: lastMessage.content },
      ...blocks,
    ];
  } else if (Array.isArray(lastMessage.content)) {
    lastMessage.content.push(...blocks);
  } else {
    throw new Error("Cannot append steering to an unsupported user message.");
  }
}

export function formatToolResult(result) {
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

export function getContextTokenCount(usage) {
  if (
    !usage ||
    !Number.isSafeInteger(usage.input_tokens) ||
    usage.input_tokens < 0 ||
    !Number.isSafeInteger(usage.output_tokens) ||
    usage.output_tokens < 0
  ) {
    return null;
  }

  const cachedInputTokens = [
    usage.cache_read_input_tokens ?? 0,
    usage.cache_creation_input_tokens ?? 0,
  ];
  if (
    cachedInputTokens.some(
      (tokens) => !Number.isSafeInteger(tokens) || tokens < 0,
    )
  ) {
    return null;
  }

  const total =
    usage.input_tokens +
    cachedInputTokens[0] +
    cachedInputTokens[1] +
    usage.output_tokens;
  return Number.isSafeInteger(total) ? total : null;
}

async function executeApprovedToolCalls(
  toolCalls,
  toolsByName,
  permissions,
  signal,
) {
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

    const tool = toolsByName.get(toolCall.name);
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

async function continueConversation(
  messages,
  tools,
  contextUsage,
  permissions,
  signal,
) {
  while (true) {
    signal.throwIfAborted();
    const steering = terminal.takeSteeringMessages();
    if (steering.length > 0) await appendSteering(messages, steering);

    terminal.startAssistantProgress();
    const stream = sendMessage({
      messages,
      tools: tools.providerTools,
      signal,
    });
    stream.on("text", terminal.updateAssistantProgress);

    const message = await stream.finalMessage();
    signal.throwIfAborted();
    contextUsage.tokens = getContextTokenCount(message.usage);
    messages.push({ role: "assistant", content: message.content });

    const toolCalls = message.content.filter(
      (block) => block.type === "tool_use",
    );
    const hasText = terminal.showAssistantResponse(message.content);
    if (!hasText && toolCalls.length === 0) {
      throw new Error("The provider returned an empty response.");
    }

    terminal.showTokenUsage(contextUsage.tokens, config.MAX_CONTEXT_TOKENS);
    if (toolCalls.length === 0) {
      notify("Assistant response complete.");
      return;
    }

    const toolResults = await executeApprovedToolCalls(
      toolCalls,
      tools.byName,
      permissions,
      signal,
    );
    messages.push({ role: "user", content: toolResults });
    signal.throwIfAborted();
  }
}

async function handlePermissionCommand(command, permissions) {
  if (command === "/permissions") {
    terminal.showToolPermissions(permissions);
    return true;
  }

  if (command === "/permissions revoke-all") {
    await saveToolPermissions(new Set());
    permissions.clear();
    terminal.showToolPermissionMessage(
      "Revoked all remembered tool permissions.",
    );
    return true;
  }

  const revokeMatch = command.match(/^\/permissions revoke (\S+)$/);
  if (revokeMatch) {
    const [, toolName] = revokeMatch;
    if (!permissions.has(toolName)) {
      terminal.showToolPermissionMessage(
        `No remembered permission for ${toolName}.`,
      );
      return true;
    }

    const updatedPermissions = new Set(permissions);
    updatedPermissions.delete(toolName);
    await saveToolPermissions(updatedPermissions);
    permissions.delete(toolName);
    terminal.showToolPermissionMessage(`Revoked permission for ${toolName}.`);
    return true;
  }

  if (command.startsWith("/permissions")) {
    terminal.showToolPermissionMessage(
      "Usage: /permissions, /permissions revoke <tool-name>, or " +
        "/permissions revoke-all",
    );
    return true;
  }

  return false;
}

async function runTurn(messages, tools, contextUsage, permissions) {
  const userMessage = await terminal.readUserMessage();
  if (!userMessage) return;
  if (await handlePermissionCommand(userMessage, permissions)) return;

  messages.push({
    role: "user",
    content: await attachResources(userMessage),
  });
  terminal.showThinking();

  const controller = new AbortController();
  terminal.setTurnInterruptHandler(() => controller.abort());
  try {
    await continueConversation(
      messages,
      tools,
      contextUsage,
      permissions,
      controller.signal,
    );
  } catch (error) {
    if (!controller.signal.aborted) throw error;
    terminal.showTurnInterrupted();
  } finally {
    terminal.setTurnInterruptHandler(undefined);
    terminal.clearAssistantProgress();
  }
}

async function main() {
  const mcpClients = await connectMcpServers();
  try {
    const discoveredTools = await discoverTools(mcpClients);
    const permissions = await loadToolPermissions();
    const tools = {
      providerTools: discoveredTools.map(
        ({ name, description, input_schema }) => ({
          name,
          description,
          input_schema,
        }),
      ),
      byName: new Map(discoveredTools.map((tool) => [tool.name, tool])),
    };
    const messages = [];
    const contextUsage = { tokens: null };

    for (;;) {
      try {
        await runTurn(messages, tools, contextUsage, permissions);
      } catch (error) {
        if (error?.name === "AbortError") return;
        terminal.showError(error);
      }
    }
  } finally {
    terminal.close();
    await Promise.all([...mcpClients.values()].map((client) => client.close()));
  }
}

const isMain = argv[1] && import.meta.url === pathToFileURL(argv[1]).href;
if (isMain) {
  await main();
}
