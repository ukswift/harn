import { readdir, readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";

const EXCLUDED_NAMES = new Set([
  ".git",
  "node_modules",
  "mcp.json",
  ".tool-permissions.json",
]);
const MAX_RESOURCE_FILES = 1000;
const MAX_RESOURCE_BYTES = 128 * 1024;
const MAX_TOTAL_RESOURCE_BYTES = 512 * 1024;
const MAX_ATTACHMENTS = 10;

function isExcluded(name) {
  return name.startsWith(".") || EXCLUDED_NAMES.has(name);
}

function isWithinRoot(root, filePath) {
  const relativePath = path.relative(root, filePath);
  return (
    relativePath !== ".." &&
    !relativePath.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relativePath)
  );
}

export async function listResources(root = process.cwd()) {
  const rootPath = await realpath(root);
  const files = [];

  async function visit(directory, relativeDirectory = "") {
    if (files.length >= MAX_RESOURCE_FILES) return;
    const entries = await readdir(directory, { withFileTypes: true });

    for (const entry of entries) {
      if (files.length >= MAX_RESOURCE_FILES) break;
      if (isExcluded(entry.name) || entry.isSymbolicLink()) continue;

      const relativePath = path.join(relativeDirectory, entry.name);
      if (entry.isDirectory()) {
        await visit(path.join(directory, entry.name), relativePath);
      } else if (entry.isFile()) {
        files.push(relativePath);
      }
    }
  }

  await visit(rootPath);
  return files.sort((left, right) => left.localeCompare(right));
}

function startsWith(content, bytes, offset = 0) {
  return (
    content.length >= offset + bytes.length &&
    content.subarray(offset, offset + bytes.length).equals(bytes)
  );
}

const MEDIA_TYPES = [
  {
    type: "image",
    mediaType: "image/png",
    matches: (content) =>
      startsWith(
        content,
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      ),
  },
  {
    type: "image",
    mediaType: "image/jpeg",
    matches: (content) => startsWith(content, Buffer.from([0xff, 0xd8, 0xff])),
  },
  {
    type: "image",
    mediaType: "image/gif",
    matches: (content) =>
      startsWith(content, Buffer.from("GIF8")) &&
      (content[4] === 0x37 || content[4] === 0x39) &&
      content[5] === 0x61,
  },
  {
    type: "image",
    mediaType: "image/webp",
    matches: (content) =>
      startsWith(content, Buffer.from("RIFF")) &&
      startsWith(content, Buffer.from("WEBP"), 8),
  },
  {
    type: "document",
    mediaType: "application/pdf",
    matches: (content) => startsWith(content, Buffer.from("%PDF-")),
  },
];

function detectMediaType(content) {
  return MEDIA_TYPES.find((mediaType) => mediaType.matches(content)) ?? null;
}

function parseResourceMentions(message) {
  const mentions = [];
  const pattern = /(?<![\w])@("(?:\\.|[^"\\])*"|[^\s@]+)/g;
  for (const match of message.matchAll(pattern)) {
    const reference = match[1].startsWith('"')
      ? JSON.parse(match[1])
      : match[1];
    mentions.push({ reference });
  }
  return mentions;
}

export async function attachResources(message, root = process.cwd()) {
  const mentions = parseResourceMentions(message);
  if (mentions.length === 0) return message;
  if (mentions.length > MAX_ATTACHMENTS) {
    throw new Error(
      `Attach no more than ${MAX_ATTACHMENTS} files per message.`,
    );
  }

  const rootPath = await realpath(root);
  const blocks = [{ type: "text", text: message }];
  let totalBytes = 0;

  for (const { reference } of mentions) {
    const segments = reference.split(/[\\/]/);
    if (
      path.isAbsolute(reference) ||
      segments.some((segment) => !segment || isExcluded(segment))
    ) {
      throw new Error(`Resource path is not allowed: ${reference}`);
    }

    const filePath = path.resolve(rootPath, reference);
    const resolvedPath = await realpath(filePath);
    if (!isWithinRoot(rootPath, resolvedPath)) {
      throw new Error(`Resource path is outside the project: ${reference}`);
    }

    const fileStat = await stat(resolvedPath);
    if (!fileStat.isFile()) {
      throw new Error(`Resource is not a file: ${reference}`);
    }
    if (fileStat.size > MAX_RESOURCE_BYTES) {
      throw new Error(`Resource is too large (128 KB maximum): ${reference}`);
    }

    const content = await readFile(resolvedPath);
    if (content.length > MAX_RESOURCE_BYTES) {
      throw new Error(`Resource is too large (128 KB maximum): ${reference}`);
    }
    totalBytes += content.length;
    if (totalBytes > MAX_TOTAL_RESOURCE_BYTES) {
      throw new Error("Attachments exceed the 512 KB total limit.");
    }
    const mediaType = detectMediaType(content);
    if (mediaType) {
      blocks.push({
        type: mediaType.type,
        source: {
          type: "base64",
          media_type: mediaType.mediaType,
          data: content.toString("base64"),
        },
        ...(mediaType.type === "document" && { title: reference }),
      });
      continue;
    }
    if (content.includes(0)) {
      throw new Error(`Resource is not a text file: ${reference}`);
    }
    blocks.push({
      type: "text",
      text: `\n\nAttached file: ${reference}\n---\n${content.toString("utf8")}\n---`,
    });
  }

  return blocks;
}
