import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const PERMISSIONS_PATH = fileURLToPath(
  new URL("../.tool-permissions.json", import.meta.url),
);

export async function loadToolPermissions() {
  let contents;
  try {
    contents = await readFile(PERMISSIONS_PATH, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return new Set();
    throw new Error("Failed to load local tool permissions", { cause: error });
  }

  let permissions;
  try {
    permissions = JSON.parse(contents);
  } catch (error) {
    throw new Error("Local tool permissions contain invalid JSON", {
      cause: error,
    });
  }

  if (
    !Array.isArray(permissions?.allowedTools) ||
    permissions.allowedTools.some(
      (name) => typeof name !== "string" || !name.trim(),
    )
  ) {
    throw new Error(
      'Local tool permissions must contain an "allowedTools" string array',
    );
  }

  return new Set(permissions.allowedTools);
}

export async function saveToolPermissions(permissions) {
  if (
    !(permissions instanceof Set) ||
    [...permissions].some((name) => typeof name !== "string" || !name.trim())
  ) {
    throw new Error("Tool permissions must be a set of non-empty tool names");
  }

  const contents = `${JSON.stringify(
    { allowedTools: [...permissions].sort() },
    null,
    2,
  )}\n`;
  await writeFile(PERMISSIONS_PATH, contents, {
    encoding: "utf8",
    mode: 0o600,
  });
}
