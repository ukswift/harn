import * as terminal from "../terminal-ui.js";
import { saveToolPermissions } from "../tool-permissions.js";

const USAGE =
  "Usage: /permissions, /permissions revoke <tool-name>, or " +
  "/permissions revoke-all";

async function showPermissions({ permissions }) {
  terminal.showToolPermissions(permissions);
}

async function revokeAll({ permissions }) {
  await saveToolPermissions(new Set());
  permissions.clear();
  terminal.showToolPermissionMessage(
    "Revoked all remembered tool permissions.",
  );
}

async function revoke(toolName, { permissions }) {
  if (!permissions.has(toolName)) {
    terminal.showToolPermissionMessage(
      `No remembered permission for ${toolName}.`,
    );
    return;
  }

  const updatedPermissions = new Set(permissions);
  updatedPermissions.delete(toolName);
  await saveToolPermissions(updatedPermissions);
  permissions.delete(toolName);
  terminal.showToolPermissionMessage(`Revoked permission for ${toolName}.`);
}

export const permissionsCommand = {
  name: "permissions",
  async run(args, context) {
    if (args.length === 0) return showPermissions(context);
    if (args.length === 1 && args[0] === "revoke-all") {
      return revokeAll(context);
    }
    if (args.length === 2 && args[0] === "revoke") {
      return revoke(args[1], context);
    }
    terminal.showToolPermissionMessage(USAGE);
  },
};
