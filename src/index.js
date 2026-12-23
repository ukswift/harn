import { argv } from "node:process";
import { pathToFileURL } from "node:url";
import { sendMessage } from "./api.js";
import { config } from "./config.js";
import { connectMcpServers, discoverMcpTools } from "./mcp.js";
import { notify } from "./notifications.js";
import { attachResources } from "./resources.js";
import { handleStopReason } from "./stop-reasons.js";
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

    const shouldContinue = await handleStopReason({
      message,
      messages,
      terminal,
      contextUsage,
      maxContextTokens: config.MAX_CONTEXT_TOKENS,
      notify,
      tools,
      permissions,
      signal,
    });
    if (!shouldContinue) return;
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
