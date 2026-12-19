import { lstat, realpath, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export const writeCodeTool = {
  name: "write_code",
  description:
    "Create or overwrite a files inside the project. This tool only writes files; it cannot run code or commands.",
  input_schema: {
    type: "object",
    properties: {
      path: {
        type: "string",
        description: "File path relative to the project root.",
      },
      content: {
        type: "string",
        description: "Complete content to write to the file.",
      },
    },
    required: ["path", "content"],
    additionalProperties: false,
  },
};

function isWithinRoot(root, candidate) {
  const pathFromRoot = relative(root, candidate);
  return (
    pathFromRoot === "" ||
    (!isAbsolute(pathFromRoot) &&
      pathFromRoot !== ".." &&
      !pathFromRoot.startsWith(`..${sep}`))
  );
}

export async function executeTool(name, input) {
  if (name !== writeCodeTool.name) {
    throw new Error(`Unsupported tool: ${name}`);
  }
  if (typeof input?.path !== "string" || typeof input.content !== "string") {
    throw new Error("write_code requires a relative path and string content");
  }
  if (isAbsolute(input.path)) {
    throw new Error(
      "write_code only accepts paths relative to the project root",
    );
  }

  const targetPath = resolve(PROJECT_ROOT, input.path);
  if (targetPath === PROJECT_ROOT || !isWithinRoot(PROJECT_ROOT, targetPath)) {
    throw new Error("write_code cannot write outside the project root");
  }

  const rootPath = await realpath(PROJECT_ROOT);
  const parentPath = await realpath(dirname(targetPath));
  if (!isWithinRoot(rootPath, parentPath)) {
    throw new Error(
      "write_code cannot write through paths outside the project",
    );
  }

  try {
    if ((await lstat(targetPath)).isSymbolicLink()) {
      throw new Error("write_code cannot overwrite symbolic links");
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  await writeFile(targetPath, input.content, "utf8");
  return `Wrote ${relative(PROJECT_ROOT, targetPath)}`;
}
