import { getMcpServers } from "../mcp.js";
import * as terminal from "../terminal-ui.js";

async function showServers() {
  const mcpServers = getMcpServers();
  if (mcpServers.length === 0) {
    terminal.showNotice("No MCP servers configured.");
    return;
  }

  const lines = mcpServers.map(({ name, disabled, toolCount }) =>
    disabled ? `${name} Disabled` : `${name} (${toolCount} tools) Enabled`,
  );
  terminal.showNotice(`MCP servers:\n${lines.join("\n")}`);
}

export const mcpCommand = {
  name: "mcp",
  async run() {
    await showServers();
  },
};
