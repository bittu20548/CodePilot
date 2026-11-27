import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {
  readWorkspaceFile,
  resolveWorkspacePath,
} from "../security/workspace";

export interface FileEdit {
  path: string;
  content: string;
  expectedOriginalHash: string;
}

interface PreparedFileEdit extends FileEdit {
  safePath: string;
  originalContent: string;
  originalHash: string;
  proposedHash: string;
  mode: number;
}

const MAX_FILES_PER_PLAN = 10;
const MAX_FILE_BYTES = 1_000_000;
const MAX_TOTAL_BYTES = 5_000_000;

function hashContent(content: string): string {
  return createHash("sha256")
    .update(content, "utf-8")
    .digest("hex");
}

async function writeAtomically(
  safePath: string,
  content: string,
  mode: number
): Promise<void> {
  const tempPath = path.join(
    path.dirname(safePath),
    `.codepilot-${randomUUID()}.tmp`
  );

  let handle: Awaited<ReturnType<typeof fs.open>> | undefined;

  try {
    handle = await fs.open(tempPath, "wx", mode);
    await handle.chmod(mode);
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
}

export async function applyMultipleFileEdits(
  edits: FileEdit[]
) {
  if (
    !Array.isArray(edits) ||
    edits.length === 0 ||
    edits.length > MAX_FILES_PER_PLAN
  ) {
    throw new Error(
      `A change plan must contain between 1 and ${MAX_FILES_PER_PLAN} files.`
    );
  }

  const resolvedPaths = new Set<string>();

  let totalBytes = 0;

  const prepared: PreparedFileEdit[] = [];

  // Phase 1: validate every file before changing anything.
  for (const edit of edits) {
    if (
      Buffer.byteLength(edit.content, "utf-8") > MAX_FILE_BYTES
    ) {
      throw new Error(`Proposed file exceeds 1 MB: ${edit.path}`);
    }

    totalBytes += Buffer.byteLength(edit.content, "utf-8");

    if (totalBytes > MAX_TOTAL_BYTES) {
      throw new Error("Change plan exceeds the 5 MB total size limit.");
    }

    const safePath = await resolveWorkspacePath(edit.path);

    if (resolvedPaths.has(safePath)) {
      throw new Error(
        "A change plan cannot contain duplicate file paths."
      );
    }

    resolvedPaths.add(safePath);

    const originalContent = await readWorkspaceFile(edit.path);
    const originalHash = hashContent(originalContent);

    if (originalHash !== edit.expectedOriginalHash) {
      throw new Error(
        `File changed since preview: ${edit.path}. Generate a new change plan.`
      );
    }

    const stats = await fs.stat(safePath);

    if (!stats.isFile()) {
      throw new Error(`Path is not a regular file: ${edit.path}`);
    }

    prepared.push({
      ...edit,
      safePath,
      originalContent,
      originalHash,
      proposedHash: hashContent(edit.content),
      mode: stats.mode & 0o777,
    });
  }

  // Phase 2: revalidate all files immediately before the first write.
  for (const edit of prepared) {
    const latestContent = await readWorkspaceFile(edit.path);

    if (hashContent(latestContent) !== edit.originalHash) {
      throw new Error(
        `File changed during preflight: ${edit.path}. No files were modified.`
      );
    }
  }

  const changed = prepared.filter(
    (edit) => edit.originalHash !== edit.proposedHash
  );

  const applied: PreparedFileEdit[] = [];

  try {
    for (const edit of changed) {
      // Recheck immediately before each replacement.
      const latestContent = await readWorkspaceFile(edit.path);

      if (hashContent(latestContent) !== edit.originalHash) {
        throw new Error(
          `File changed before replacement: ${edit.path}.`
        );
      }

      await writeAtomically(
        edit.safePath,
        edit.content,
        edit.mode
      );

      applied.push(edit);
    }
  } catch (applyError) {
    const rollbackFailures: string[] = [];

    for (const edit of [...applied].reverse()) {
      try {
        const currentContent = await readWorkspaceFile(edit.path);

        if (hashContent(currentContent) !== edit.proposedHash) {
          throw new Error(
            "File changed after replacement; refusing to overwrite external changes."
          );
        }

        await writeAtomically(
          edit.safePath,
          edit.originalContent,
          edit.mode
        );
      } catch (rollbackError) {
        rollbackFailures.push(
          `${edit.path}: ${
            rollbackError instanceof Error
              ? rollbackError.message
              : "Unknown rollback error"
          }`
        );
      }
    }

    if (rollbackFailures.length > 0) {
      throw new Error(
        `Multi-file apply failed: ${
          applyError instanceof Error
            ? applyError.message
            : "Unknown error"
        }. Rollback also failed: ${rollbackFailures.join("; ")}`
      );
    }

    throw new Error(
      `Multi-file apply failed. Previously applied files were rolled back: ${
        applyError instanceof Error
          ? applyError.message
          : "Unknown error"
      }`
    );
  }

  return {
    applied: true,
    filesChanged: changed.length,
    filesUnchanged: prepared.length - changed.length,
    files: prepared.map((edit) => ({
      path: edit.path,
      applied: edit.originalHash !== edit.proposedHash,
      originalHash: edit.originalHash,
      newHash: edit.proposedHash,
    })),
    message: "Multi-file change plan applied successfully.",
  };
}
