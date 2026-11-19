
import path from "node:path";

import { readWorkspaceFile } from "../security/workspace";
import type { EmbeddingProvider } from "../providers/embedding.provider";

import { chunkCode } from "./code-chunker";
import { VectorStore } from "./vector-store";

// Only actual source-code files are indexed.
const ALLOWED_EXTENSIONS = new Set([
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".py",
  ".java",
  ".go",
  ".rs",
  ".php"
]);

const IGNORED_DIRECTORIES = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "coverage",
  ".next",
  ".turbo",
  "vendor",
  "__pycache__",
  ".venv"
]);

const IGNORED_FILES = new Set([
  ".env",
  ".env.local",
  ".env.production",
  ".env.development",
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml"
]);

const MAX_FILES = 100;
const MAX_FILE_CHARS = 50_000;
const MAX_TOTAL_CHARS = 500_000;

interface IndexFailure {
  file: string;
  error: string;
}

export interface RepositoryIndexResult {
  status: "completed" | "partial" | "failed";
  workspace: string;

  summary: {
    filesAvailable: number;
    filesScanned: number;
    filesIndexed: number;
    filesFailed: number;
    totalChunks: number;
    totalCharacters: number;
    storedVectors: number;
  };

  indexedFiles: string[];
  failedFiles: IndexFailure[];

  store: VectorStore;
}

// Check whether a file should be indexed.
function isEligibleFile(file: string): boolean {
  const extension = path.extname(file).toLowerCase();
  const filename = path.basename(file).toLowerCase();

  if (!ALLOWED_EXTENSIONS.has(extension)) {
    return false;
  }

  if (IGNORED_FILES.has(filename)) {
    return false;
  }

  const segments = file.split(/[\\/]+/);

  if (
    segments.some((segment) =>
      IGNORED_DIRECTORIES.has(segment)
    )
  ) {
    return false;
  }

  return true;
}

export async function indexRepository(
  workspace: string,
  files: string[],
  embeddingProvider: EmbeddingProvider
): Promise<RepositoryIndexResult> {

  const store = new VectorStore();

  // Filter eligible files and enforce scan limit.
  const candidates = files
    .filter(isEligibleFile)
    .slice(0, MAX_FILES);

  const indexedFiles: string[] = [];
  const failedFiles: IndexFailure[] = [];

  let filesScanned = 0;
  let totalChunks = 0;
  let totalCharacters = 0;

  for (const file of candidates) {

    if (totalCharacters >= MAX_TOTAL_CHARS) {
      break;
    }

    try {
      // 1. Read file safely.
      const content = await readWorkspaceFile(
        `${workspace}/${file}`
      );

      // 2. Apply file and repository size limits.
      const remainingChars =
        MAX_TOTAL_CHARS - totalCharacters;

      const limitedContent = content.slice(
        0,
        Math.min(
          MAX_FILE_CHARS,
          remainingChars
        )
      );

      filesScanned++;
      totalCharacters += limitedContent.length;

      if (!limitedContent.trim()) {
        continue;
      }

      // 3. Split source code into meaningful chunks.
      const chunks = chunkCode(
        limitedContent,
        file,
        {
          maxLines: 40,
          overlapLines: 5
        }
      );

      if (chunks.length === 0) {
        continue;
      }

      // 4. Generate embeddings and store vectors.
      await store.addChunks(
        chunks,
        embeddingProvider
      );

      indexedFiles.push(file);
      totalChunks += chunks.length;

    } catch (error) {

      failedFiles.push({
        file,
        error:
          error instanceof Error
            ? error.message
            : "Unknown indexing error"
      });

    }
  }

  // 5. Determine indexing status.
  let status: RepositoryIndexResult["status"] =
    "completed";

  if (failedFiles.length > 0) {
    status =
      indexedFiles.length > 0
        ? "partial"
        : "failed";
  }

  // 6. Return indexing report and vector store.
  return {
    status,
    workspace,

    summary: {
      filesAvailable: files.length,
      filesScanned,
      filesIndexed: indexedFiles.length,
      filesFailed: failedFiles.length,
      totalChunks,
      totalCharacters,
      storedVectors: store.size
    },

    indexedFiles,
    failedFiles,
    store
  };
}
