
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { resolveWorkspacePath } from "../security/workspace";

const listFilesSchema = z.object({
  path: z.string().min(1).max(500),
});

const IGNORED_DIRECTORIES = new Set([
  "node_modules",
  ".git",
  "dist",
]);

export const listFilesTool = {
  name: "list_files",

  description:
    "List files and directories inside an allowed workspace directory.",

  schema: listFilesSchema,

  async execute(input: unknown) {
    const { path: requestedPath } =
      listFilesSchema.parse(input);

    const safePath =
      await resolveWorkspacePath(requestedPath);

    const stats = await fs.stat(safePath);

    if (!stats.isDirectory()) {
      throw new Error("The requested path is not a directory");
    }

    const entries = await fs.readdir(safePath, {
      withFileTypes: true,
    });

    const results = entries
      .filter((entry) => {
        if (entry.isSymbolicLink()) return false;

        if (IGNORED_DIRECTORIES.has(entry.name)) {
          return false;
        }

        return entry.isFile() || entry.isDirectory();
      })
      .slice(0, 200)
      .map((entry) => ({
        name: entry.name,
        type: entry.isDirectory() ? "directory" : "file",
        path: path.posix.join(requestedPath, entry.name),
      }));

    return {
      directory: requestedPath,
      total: results.length,
      entries: results,
    };
  },
};
