import { createHash } from "node:crypto";
import { z } from "zod";
import { readWorkspaceFile } from "../security/workspace";

const previewFileEditSchema = z.object({
  path: z.string().min(1).max(500),
  content: z.string().max(1_000_000),
});

function hashContent(content: string): string {
  return createHash("sha256")
    .update(content, "utf-8")
    .digest("hex");
}

function createDiff(
  original: string,
  proposed: string
): string {
  const oldLines = original.split(/\r?\n/);
  const newLines = proposed.split(/\r?\n/);

  let prefix = 0;

  while (
    prefix < oldLines.length &&
    prefix < newLines.length &&
    oldLines[prefix] === newLines[prefix]
  ) {
    prefix++;
  }

  let suffix = 0;

  while (
    suffix < oldLines.length - prefix &&
    suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] ===
      newLines[newLines.length - 1 - suffix]
  ) {
    suffix++;
  }

  if (prefix === oldLines.length && prefix === newLines.length) {
    return "No changes detected.";
  }

  const removed = oldLines.slice(
    prefix,
    oldLines.length - suffix
  );

  const added = newLines.slice(
    prefix,
    newLines.length - suffix
  );

  const oldStart = prefix + 1;
  const newStart = prefix + 1;

  const lines = [
    `--- ${"original"}`,
    `+++ ${"proposed"}`,
    `@@ -${oldStart},${removed.length} +${newStart},${added.length} @@`,
    ...removed.map((line) => `-${line}`),
    ...added.map((line) => `+${line}`),
  ];

  return lines.join("\n");
}

export const previewFileEditTool = {
  name: "preview_file_edit",

  description:
    "Preview a proposed replacement for an existing workspace file. Does not modify the file.",

  schema: previewFileEditSchema,

  async execute(input: unknown) {
    const { path, content } =
      previewFileEditSchema.parse(input);

    const originalContent = await readWorkspaceFile(path);

    const originalHash = hashContent(originalContent);
    const proposedHash = hashContent(content);

    return {
      path,
      changed: originalHash !== proposedHash,
      originalHash,
      proposedHash,
      diff: createDiff(originalContent, content),
      originalCharacters: originalContent.length,
      proposedCharacters: content.length,
      message:
        originalHash === proposedHash
          ? "The proposed content is identical to the original file."
          : "Preview generated. The original file has not been modified.",
    };
  },
};
