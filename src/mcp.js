import { readFile } from "node:fs/promises";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { fileURLToPath } from "node:url";

const CLIENT_INFO = { name: "harn", version: "1.0.0" };
const CONFIG_URL = new URL("../mcp.json", import.meta.url);
const PROJECT_ROOT = fileURLToPath(new URL("..", import.meta.url));

export async function loadMcpConfig(configUrl = CONFIG_URL) {
  const config = JSON.parse(await readFile(configUrl, "utf8"));
  const servers = config?.mcpServers;
  if (!servers || typeof servers !== "object" || Array.isArray(servers)) {
    throw new Error('mcp.json must define an object named "mcpServers"');
  }
  return servers;
}

export const mcpServers = [];

export function getMcpServers() {
  return mcpServers;
}

export async function connectMcpServers(configUrl = CONFIG_URL) {
  const configServers = await loadMcpConfig(configUrl);

  const entries = Object.entries(configServers);
  for (const [name, server] of entries) {
    if (typeof server?.command !== "string" || !server.command.trim()) {
      throw new Error(`MCP server "${name}" must define a command`);
    }
  }

  mcpServers.length = 0;
  let connectingServer;
  try {
    for (const [name, server] of entries) {
      if (server.disabled === true) {
        mcpServers.push({ name, disabled: true });
        continue;
      }
      connectingServer = name;
      const { disabled: _disabled, ...options } = server;
      const client = new Client(CLIENT_INFO);
      const args = server.args?.map((arg) =>
        arg.replaceAll("${PROJECT_ROOT}", PROJECT_ROOT),
      );
      await client.connect(
        new StdioClientTransport({ ...options, ...(args && { args }) }),
      );
      const { tools } = await client.listTools();
      mcpServers.push({
        name,
        disabled: false,
        client,
        tools,
        toolCount: tools.length,
      });
    }
  } catch (error) {
    const clients = mcpServers.flatMap(({ client }) =>
      client ? [client] : [],
    );
    await Promise.all(clients.map((client) => client.close()));
    mcpServers.length = 0;
    throw new Error(`Failed to connect to MCP server "${connectingServer}"`, {
      cause: error,
    });
  }

  return mcpServers;
}

export function discoverMcpTools() {
  const tools = [];
  for (const {
    name: serverName,
    client,
    tools: serverTools = [],
  } of mcpServers) {
    if (!client) continue;

    for (const tool of serverTools) {
      const name = `mcp_${serverName}_${tool.name}`.replace(
        /[^a-zA-Z0-9_-]/g,
        "_",
      );
      if (name.length > 64) {
        throw new Error(`MCP tool name is too long for the provider: ${name}`);
      }

      tools.push({
        name,
        description: tool.description,
        input_schema: tool.inputSchema,
        call: (input) => client.callTool({ name: tool.name, arguments: input }),
      });
    }
  }

  return tools;
}
