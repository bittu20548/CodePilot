
import { projectAnalyzerTool } from "../tools/project-analyzer.tool";
import { readWorkspaceFile } from "../security/workspace";

import { OllamaEmbeddingProvider } from "../providers/ollama-embedding.provider";
import { PostgresVectorStore } from "../retrieval/postgres-vector-store";
import { chunkCode } from "../retrieval/code-chunker";

import { prisma } from "../lib/prisma";

interface ProjectAnalysis {
  files?: string[];
}

async function main() {
  const workspace = "demo-project";

  const embeddingProvider = new OllamaEmbeddingProvider();

  const vectorStore = new PostgresVectorStore(
    embeddingProvider
  );

  console.log("================================");
  console.log(" CODEPILOT POSTGRES VECTOR TEST");
  console.log("================================");

  try {
    // 1. Discover repository files.
    console.log("\nScanning repository...");

    const analysis = await projectAnalyzerTool.execute({
      path: workspace,
    }) as ProjectAnalysis;

    const allowedExtensions = new Set([
      ".js", ".jsx", ".ts", ".tsx",
      ".mjs", ".cjs", ".py", ".java",
      ".go", ".rs", ".php",
    ]);

    const files = (analysis.files ?? []).filter((file) =>
      allowedExtensions.has(
        file.substring(file.lastIndexOf(".")).toLowerCase()
      )
    );

    console.log("Source files found:", files.length);

    // 2. Read, chunk and persist each source file.
    for (const file of files) {
      console.log("\nIndexing:", file);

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
        chunks
      );

      console.log("File ID:", result.fileId);
      console.log("Chunks indexed:", result.chunksIndexed);
    }

    // 3. Search persistent vectors.
    const query = "Where is the logic that retrieves users?";

    console.log("\nSearching:", query);

    const results = await vectorStore.search(query, 5);

    console.log("\n========== SEARCH RESULTS ==========");

    for (const result of results) {
      console.log("\nFile:", result.filePath);
      console.log("Lines:", `${result.startLine}-${result.endLine}`);
      console.log("Similarity:", result.score.toFixed(4));
      console.log("Code:\n", result.content);
    }

    console.log("\n====================================");
    console.log("PERSISTENT VECTOR TEST COMPLETED");
  } catch (error) {
    console.error("Persistent vector test failed:", error);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

main();
