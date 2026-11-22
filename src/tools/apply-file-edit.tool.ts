
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import {
  readWorkspaceFile,
  resolveWorkspacePath,
} from "../security/workspace";

const applyFileEditSchema = z.object({
  path: z.string().min(1).max(500),
  content: z.string().max(1_000_000),
  expectedOriginalHash: z.string().regex(/^[a-f0-9]{64}$/),
});

function hashContent(content: string): string {
  return createHash("sha256")
    .update(content, "utf-8")
    .digest("hex");
}

export const applyFileEditTool = {
  name: "apply_file_edit",

  description:
    "Apply an explicitly approved file replacement if the original file hash still matches.",

  schema: applyFileEditSchema,

  async execute(input: unknown) {
    const {
      path: requestedPath,
      content,
      expectedOriginalHash,
    } = applyFileEditSchema.parse(input);

    if (Buffer.byteLength(content, "utf-8") > 1_000_000) {
      throw new Error("File exceeds the 1 MB size limit");
    }

    const safePath = await resolveWorkspacePath(requestedPath);

    const originalContent = await readWorkspaceFile(requestedPath);
    const originalHash = hashContent(originalContent);

    if (originalHash !== expectedOriginalHash) {
      throw new Error(
        "File has changed since preview. Generate a new preview before applying."
      );
    }

    const proposedHash = hashContent(content);

    if (originalHash === proposedHash) {
      return {
        path: requestedPath,
        applied: false,
        message: "No changes to apply. File already has the proposed content.",
      };
    }

    const stats = await fs.stat(safePath);

    if (!stats.isFile()) {
      throw new Error("Path is not a regular file");
    }

    // Check the original again immediately before replacement.
    const latestContent = await readWorkspaceFile(requestedPath);
    const latestHash = hashContent(latestContent);

    if (latestHash !== expectedOriginalHash) {
      throw new Error(
        "File changed during the apply operation. Generate a new preview."
      );
    }

    // Create a temporary file in the same directory.
    const tempPath = path.join(
      path.dirname(safePath),
      `.codepilot-${randomUUID()}.tmp`
    );

    let handle: Awaited<ReturnType<typeof fs.open>> | undefined;

    try {
      handle = await fs.open(
        tempPath,
        "wx",
        stats.mode & 0o777
      );

      await handle.writeFile(content, "utf-8");
      await handle.sync();
      await handle.close();
      handle = undefined;

      await fs.rename(tempPath, safePath);
    } catch (error) {
      if (handle) {
        await handle.close().catch(() => undefined);
      }

      await fs.unlink(tempPath).catch(() => undefined);

      throw error;
    }

    return {
      path: requestedPath,
      applied: true,
      originalHash,
      newHash: proposedHash,
      message: "File edit applied successfully.",
    };
  },
};
