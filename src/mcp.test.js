import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { connectMcpServers, discoverMcpTools } from "./mcp.js";

const ECHO_SERVER = `
import readline from "node:readline";

const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  const message = JSON.parse(line);
  if (message.method === "initialize") {
    process.stdout.write(JSON.stringify({
      jsonrpc: "2.0",
      id: message.id,
      result: {
        protocolVersion: message.params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: "test-server", version: "1.0.0" },
      },
    }) + "\\n");
  } else if (message.method === "tools/list") {
    process.stdout.write(JSON.stringify({
      jsonrpc: "2.0",
      id: message.id,
      result: {
        tools: [
          {
            name: "echo",
            description: "Echo the input",
            inputSchema: { type: "object" },
          },
        ],
      },
    }) + "\\n");
  }
});
`;

async function createConfig(t, mcpServers) {
  const root = await mkdtemp(path.join(os.tmpdir(), "harn-mcp-"));
  t.after(() => rm(root, { force: true, recursive: true }));
  const configUrl = path.join(root, "mcp.json");
  await writeFile(configUrl, `${JSON.stringify({ mcpServers }, null, 2)}\n`);
  return { configUrl, root };
}

test("connects only enabled servers and records their tool counts", async (t) => {
  const { configUrl, root } = await createConfig(t, {});
  const scriptPath = path.join(root, "server.mjs");
  await writeFile(scriptPath, ECHO_SERVER);
  await writeFile(
    configUrl,
    JSON.stringify({
      mcpServers: {
        echo: { command: process.execPath, args: [scriptPath] },
        skipped: { command: "not-a-real-command", disabled: true },
      },
    }),
  );

  const servers = await connectMcpServers(configUrl);
  t.after(() =>
    Promise.all(
      servers.flatMap(({ client }) => (client ? [client.close()] : [])),
    ),
  );

  assert.deepEqual(
    servers.map(({ name, disabled, toolCount }) => ({
      name,
      disabled,
      toolCount,
    })),
    [
      { name: "echo", disabled: false, toolCount: 1 },
      { name: "skipped", disabled: true, toolCount: undefined },
    ],
  );
  assert.deepEqual(
    discoverMcpTools().map(({ name }) => name),
    ["mcp_echo_echo"],
  );
});
