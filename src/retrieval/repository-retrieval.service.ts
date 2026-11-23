import path from "node:path";

import { repositoryAnalyzerTool } from "../tools/repository-analyzer.tool";
import { OllamaEmbeddingProvider } from "../providers/ollama-embedding.provider";
import { PostgresVectorStore } from "./postgres-vector-store";
import { chunkCode } from "./code-chunker";
import { readWorkspaceFile } from "../security/workspace";

interface RepositoryAnalysis {
  status?: string;
  repositoryContext?: string;
  analysis?: {
    structure?: {
      data?: {
        files?: string[];
      };
    };
  };
}

const ALLOWED_EXTENSIONS = new Set([
  ".js", ".jsx", ".mjs", ".cjs",
  ".ts", ".tsx", ".mts", ".cts",
  ".py", ".java", ".go", ".rs", ".php",
]);

const embeddingProvider = new OllamaEmbeddingProvider();
const vectorStore = new PostgresVectorStore(embeddingProvider);

export async function searchRepository(
  query: string,
  workspace: string,
  topK: number = 5
) {
  if (!query.trim()) {
    throw new Error("Search query cannot be empty");
  }

  if (!workspace.trim()) {
    throw new Error("Workspace cannot be empty");
  }

  if (!Number.isInteger(topK) || topK < 1 || topK > 20) {
    throw new Error("topK must be between 1 and 20");
  }

  // 1. Analyze the repository.
  const analysis = await repositoryAnalyzerTool.execute({
    path: workspace,
  }) as RepositoryAnalysis;

  const files = analysis.analysis?.structure?.data?.files;

  if (!Array.isArray(files)) {
    throw new Error("Repository scan did not return a valid file list");
  }

  // 2. Select supported source files.
  const sourceFiles = [
    ...new Set(
      files.filter((file) =>
        ALLOWED_EXTENSIONS.has(
          path.extname(file).toLowerCase()
        )
      )
    ),
  ];

  const indexedFiles: string[] = [];
  const skippedFiles: string[] = [];

  const failedFiles: Array<{
    file: string;
    error: string;
  }> = [];

  let totalChunks = 0;

  // 3. Index source files.
  for (const file of sourceFiles) {
    try {
      const content = await readWorkspaceFile(
        `${workspace}/${file}`
      );

      const chunks = chunkCode(content, file, {
        maxLines: 40,
        overlapLines: 5,
      });

      const result = await vectorStore.indexFile(
        workspace,
        file,
        content,
        chunks
      );

      if (result.status === "skipped") {
        skippedFiles.push(file);
      } else {
        indexedFiles.push(file);
      }

      totalChunks += result.chunksIndexed;
    } catch (error) {
      failedFiles.push({
        file,
        error:
          error instanceof Error
            ? error.message
            : "Unknown indexing error",
      });
    }
  }

  // 4. Clean up stale records only after a complete scan.
  const processedFiles =
    indexedFiles.length + skippedFiles.length;

  const indexingComplete =
    failedFiles.length === 0 &&
    processedFiles === sourceFiles.length;

  let deletedFiles = 0;

  let cleanupStatus:
    | "completed"
    | "skipped-indexing-failed"
    | "skipped-no-source-files" = "skipped-no-source-files";

  if (sourceFiles.length > 0 && !indexingComplete) {
    cleanupStatus = "skipped-indexing-failed";
  }

  if (sourceFiles.length > 0 && indexingComplete) {
    deletedFiles = await vectorStore.removeDeletedFiles(
      workspace,
      sourceFiles
    );

    cleanupStatus = "completed";
  }

  if (processedFiles === 0) {
    const details = failedFiles
      .map(({ file, error }) => `${file}: ${error}`)
      .join("; ");

    throw new Error(
      `No source files could be indexed. Failures: ${details || "No supported source files discovered."}`
    );
  }

  // 5. Retrieve relevant code chunks.
  const searchResults = await vectorStore.search(
    query,
    workspace,
    topK
  );

  return {
    workspace,
    repositoryStatus: analysis.status ?? "analyzed",
    repositoryContext:
      analysis.repositoryContext ??
      "Repository analysis context is unavailable.",

    indexing: {
      status: indexingComplete ? "completed" : "partial",
      filesDiscovered: sourceFiles.length,
      filesIndexed: indexedFiles.length,
      filesSkipped: skippedFiles.length,
      filesProcessed: processedFiles,
      chunksIndexed: totalChunks,
      indexedFiles,
      skippedFiles,
      failedFiles,
      cleanup: {
        status: cleanupStatus,
        deletedFiles,
      },
    },

    results: searchResults,
  };
}
