import { readFile } from "node:fs/promises";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { fileURLToPath } from "node:url";

const CLIENT_INFO = { name: "harn", version: "1.0.0" };
const CONFIG_URL = new URL("../mcp.json", import.meta.url);
const PROJECT_ROOT = fileURLToPath(new URL("..", import.meta.url));

export async function connectMcpServers() {
  const config = JSON.parse(await readFile(CONFIG_URL, "utf8"));
  const servers = config?.mcpServers;
  if (!servers || typeof servers !== "object" || Array.isArray(servers)) {
    throw new Error('mcp.json must define an object named "mcpServers"');
  }

  const entries = Object.entries(servers);
  for (const [name, server] of entries) {
    if (typeof server?.command !== "string" || !server.command.trim()) {
      throw new Error(`MCP server "${name}" must define a command`);
    }
  }

  const clients = new Map();
  let connectingServer;
  try {
    for (const [name, server] of entries) {
      connectingServer = name;
      const client = new Client(CLIENT_INFO);
      clients.set(name, client);
      const args = server.args?.map((arg) =>
        arg.replaceAll("${PROJECT_ROOT}", PROJECT_ROOT),
      );
      await client.connect(
        new StdioClientTransport({ ...server, ...(args && { args }) }),
      );
    }
  } catch (error) {
    await Promise.all([...clients.values()].map((client) => client.close()));
    throw new Error(`Failed to connect to MCP server "${connectingServer}"`, {
      cause: error,
    });
  }

  return clients;
}

export async function discoverMcpTools(clients) {
  const tools = [];
  for (const [serverName, client] of clients) {
    const result = await client.listTools();

    for (const tool of result.tools) {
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
