import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { attachResources, listResources } from "./resources.js";

async function createProject(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), "harn-resources-"));
  t.after(() => rm(root, { force: true, recursive: true }));
  return root;
}

test("resource picker lists project files but omits hidden and local config files", async (t) => {
  const root = await createProject(t);
  await mkdir(path.join(root, "src"));
  await writeFile(path.join(root, "src", "index.js"), "export {};");
  await writeFile(path.join(root, ".env.local"), "secret");
  await writeFile(path.join(root, "mcp.json"), "{}");

  assert.deepEqual(await listResources(root), [path.join("src", "index.js")]);
});

test("attaches quoted paths with spaces as separate text blocks", async (t) => {
  const root = await createProject(t);
  await mkdir(path.join(root, "docs"));
  await writeFile(path.join(root, "docs", "project notes.txt"), "Useful notes");

  const content = await attachResources(
    'Summarize @"docs/project notes.txt"',
    root,
  );

  assert.deepEqual(content, [
    { type: "text", text: 'Summarize @"docs/project notes.txt"' },
    {
      type: "text",
      text: "\n\nAttached file: docs/project notes.txt\n---\nUseful notes\n---",
    },
  ]);
});

test("attaches images as base64 image blocks", async (t) => {
  const root = await createProject(t);
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  await writeFile(path.join(root, "pixel.png"), png);

  const content = await attachResources("Describe @pixel.png", root);

  assert.deepEqual(content, [
    { type: "text", text: "Describe @pixel.png" },
    {
      type: "image",
      source: {
        type: "base64",
        media_type: "image/png",
        data: png.toString("base64"),
      },
    },
  ]);
});

test("attaches PDFs as base64 document blocks", async (t) => {
  const root = await createProject(t);
  const pdf = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n");

  await writeFile(path.join(root, "notes.pdf"), pdf);

  const content = await attachResources("Summarize @notes.pdf", root);

  assert.deepEqual(content, [
    { type: "text", text: "Summarize @notes.pdf" },
    {
      type: "document",
      source: {
        type: "base64",
        media_type: "application/pdf",
        data: pdf.toString("base64"),
      },
      title: "notes.pdf",
    },
  ]);
});

test("rejects binary files that are not supported images", async (t) => {
  const root = await createProject(t);
  await writeFile(path.join(root, "data.bin"), Buffer.from([1, 0, 2]));

  await assert.rejects(attachResources("@data.bin", root), {
    message: /not a text file/,
  });
});

test("does not interpret an email address as a resource mention", async () => {
  const message = "Send the notes to person@example.com";
  assert.equal(await attachResources(message), message);
});

test("does not allow attaching paths outside the project or hidden files", async (t) => {
  const root = await createProject(t);
  const outsidePath = path.join(
    path.dirname(root),
    `${path.basename(root)}-outside.txt`,
  );
  t.after(() => rm(outsidePath, { force: true }));
  await writeFile(outsidePath, "outside");
  await writeFile(path.join(root, ".env.local"), "secret");

  await assert.rejects(
    attachResources("@../" + path.basename(outsidePath), root),
    {
      message: /not allowed/,
    },
  );
  await assert.rejects(attachResources("@.env.local", root), {
    message: /not allowed/,
  });
});
