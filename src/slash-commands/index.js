import { mcpCommand } from "./mcp.js";
import { permissionsCommand } from "./permissions.js";

const commands = [permissionsCommand, mcpCommand];

export function parseSlashCommand(input) {
  if (typeof input !== "string" || !input.startsWith("/")) return null;
  const [name, ...args] = input.trim().split(/\s+/);
  return { name: name.slice(1), args };
}

export async function handleSlashCommand(input, context) {
  const parsed = parseSlashCommand(input);
  if (!parsed) return false;

  const command = commands.find(({ name }) => name === parsed.name);
  if (!command) return false;

  await command.run(parsed.args, context);
  return true;
}
