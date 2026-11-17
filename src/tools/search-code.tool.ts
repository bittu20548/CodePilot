
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { resolveWorkspacePath, readWorkspaceFile } from "../security/workspace";

const searchCodeSchema = z.object({
  path: z.string().min(1).max(500),
  query: z.string().min(1).max(200),
  maxResults: z.number().int().min(1).max(100).default(50),
});

const IGNORED_DIRECTORIES = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "coverage",
  ".next",
]);

const IGNORED_FILES = new Set([
  ".env",
  ".env.local",
  ".env.production",
  ".env.development",
]);

const CODE_EXTENSIONS = new Set([
  ".ts", ".tsx", ".js", ".jsx",
  ".json", ".html", ".css", ".scss",
  ".md", ".py", ".java", ".go",
  ".rs", ".php", ".sql", ".yaml",
  ".yml", ".toml", ".sh", ".c",
  ".cpp", ".h", ".cs", ".vue",
  ".svelte",
]);

const MAX_FILES_TO_SCAN = 1000;
const MAX_DEPTH = 10;

export const searchCodeTool = {
  name: "search_code",

  description:
    "Search for text in source code files inside an allowed workspace directory.",

  schema: searchCodeSchema,

  async execute(input: unknown) {
    const {
      path: requestedPath,
      query,
      maxResults,
    } = searchCodeSchema.parse(input);

    const safeRoot = await resolveWorkspacePath(requestedPath);
    const rootStats = await fs.stat(safeRoot);

    if (!rootStats.isDirectory()) {
      throw new Error("Search path must be a directory");
    }

    const results: {
      file: string;
      line: number;
      content: string;
    }[] = [];

    let scannedFiles = 0;
    let stoppedEarly = false;

    const searchDirectory = async (
      directory: string,
      relativeDirectory: string,
      depth: number
    ): Promise<void> => {
      if (
        depth > MAX_DEPTH ||
        scannedFiles >= MAX_FILES_TO_SCAN ||
        results.length >= maxResults
      ) {
        stoppedEarly = true;
        return;
      }

      const entries = await fs.readdir(directory, {
        withFileTypes: true,
      });

      for (const entry of entries) {
        if (
          scannedFiles >= MAX_FILES_TO_SCAN ||
          results.length >= maxResults
        ) {
          stoppedEarly = true;
          return;
        }

        if (entry.isSymbolicLink()) continue;

        if (entry.isDirectory()) {
          if (IGNORED_DIRECTORIES.has(entry.name)) continue;

          const childRelativePath = path.posix.join(
            relativeDirectory,
            entry.name
          );

          const safeChild = await resolveWorkspacePath(
            childRelativePath
          );

          await searchDirectory(
            safeChild,
            childRelativePath,
            depth + 1
          );

          continue;
        }

        if (!entry.isFile()) continue;
        if (IGNORED_FILES.has(entry.name)) continue;

        const extension = path.extname(entry.name).toLowerCase();

        if (!CODE_EXTENSIONS.has(extension)) continue;

        scannedFiles++;

        const relativeFilePath = path.posix.join(
          relativeDirectory,
          entry.name
        );

        const content = await readWorkspaceFile(
          relativeFilePath
        );

        const lines = content.split(/\r?\n/);

        for (let index = 0; index < lines.length; index++) {
          if (
            lines[index].toLowerCase().includes(query.toLowerCase())
          ) {
            results.push({
              file: relativeFilePath,
              line: index + 1,
              content: lines[index].trim().slice(0, 500),
            });

            if (results.length >= maxResults) {
              stoppedEarly = true;
              return;
            }
          }
        }
      }
    };

    await searchDirectory(safeRoot, requestedPath, 0);

    return {
      query,
      directory: requestedPath,
      scannedFiles,
      totalMatches: results.length,
      stoppedEarly,
      results,
    };
  },
};
