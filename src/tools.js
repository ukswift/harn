import { lstat, realpath, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function isWithinRoot(root, candidate) {
  const pathFromRoot = relative(root, candidate);
  return (
    pathFromRoot === "" ||
    (!isAbsolute(pathFromRoot) &&
      pathFromRoot !== ".." &&
      !pathFromRoot.startsWith(`..${sep}`))
  );
}

async function writeCode(path, content) {
  if (typeof path !== "string" || typeof content !== "string") {
    throw new Error("write_code requires a relative path and string content");
  }
  if (isAbsolute(path)) {
    throw new Error(
      "write_code only accepts paths relative to the project root",
    );
  }

  const targetPath = resolve(PROJECT_ROOT, path);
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

  await writeFile(targetPath, content, "utf8");
  return `Wrote ${relative(PROJECT_ROOT, targetPath)}`;
}

export function loadBuiltinTools() {
  return [
    {
      name: "write_code",
      description: "Write or overwrite a file inside the project.",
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
      call: async ({ path, content }) => ({
        content: [{ type: "text", text: await writeCode(path, content) }],
      }),
    },
  ];
}
