
import { projectAnalyzerTool } from "../tools/project-analyzer.tool";
import { OllamaEmbeddingProvider } from "../providers/ollama-embedding.provider";
import { indexRepository } from "../retrieval/repository-indexer";

interface ProjectAnalysis {
  files?: string[];
}

async function main() {
  const workspace = "demo-project";

  const embeddingProvider =
    new OllamaEmbeddingProvider();

  console.log("================================");
  console.log("  CODEPILOT REPOSITORY INDEXER");
  console.log("================================");

  // 1. Scan repository.
  console.log("\nScanning repository...");

  const analysis = await projectAnalyzerTool.execute({
    path: workspace
  }) as ProjectAnalysis;

  const files = analysis.files ?? [];

  console.log("Files discovered:", files.length);

  // 2. Index repository.
  console.log("\nGenerating code embeddings...");

  const result = await indexRepository(
    workspace,
    files,
    embeddingProvider
  );

  // 3. Display indexing report.
  console.log("\n========== INDEX REPORT ==========");

  console.log("Status:", result.status);

  console.log(
    "Files scanned:",
    result.summary.filesScanned
  );

  console.log(
    "Files indexed:",
    result.summary.filesIndexed
  );

  console.log(
    "Files failed:",
    result.summary.filesFailed
  );

  console.log(
    "Total chunks:",
    result.summary.totalChunks
  );

  console.log(
    "Stored vectors:",
    result.summary.storedVectors
  );

  console.log("\nIndexed files:");

  for (const file of result.indexedFiles) {
    console.log("-", file);
  }

  if (result.failedFiles.length > 0) {
    console.log("\nFailed files:");

    for (const failure of result.failedFiles) {
      console.log("-", failure.file, failure.error);
    }
  }

  // 4. Test semantic search against indexed repository.
  if (result.store.size > 0) {
    const query = "Where is the logic that retrieves users?";

    console.log("\nSearching:", query);

    const searchResults = await result.store.search(
      query,
      embeddingProvider,
      3
    );

    console.log("\n========== SEARCH RESULTS ==========");

    for (const item of searchResults) {
      console.log("\nFile:", item.filePath);
      console.log(
        "Lines:",
        `${item.startLine}-${item.endLine}`
      );
      console.log("Similarity:", item.score.toFixed(4));
      console.log("Code:\n", item.content);
    }
  }

  console.log("\n====================================");
}

main().catch((error) => {
  console.error("Repository indexing failed:", error);
  process.exitCode = 1;
});
