
import { OllamaEmbeddingProvider } from "../providers/ollama-embedding.provider";
import { cosineSimilarity } from "../retrieval/similarity";

async function main() {
  const embeddingProvider = new OllamaEmbeddingProvider();

  const sentenceA =
    "A function that retrieves users from a database";

  const sentenceB =
    "Fetch all user records";

  console.log("Generating first embedding...");

  const vectorA = await embeddingProvider.embed(sentenceA);

  console.log("Generating second embedding...");

  const vectorB = await embeddingProvider.embed(sentenceB);

  const similarity = cosineSimilarity(vectorA, vectorB);

  console.log("------------------------------");
  console.log("CODEPILOT EMBEDDING TEST");
  console.log("------------------------------");

  console.log("Vector A dimensions:", vectorA.length);
  console.log("Vector B dimensions:", vectorB.length);

  console.log(
    "First 5 vector values:",
    vectorA.slice(0, 5)
  );

  console.log(
    "Cosine similarity:",
    similarity.toFixed(4)
  );

  console.log("------------------------------");
}

main().catch((error) => {
  console.error("Embedding test failed:", error);
  process.exitCode = 1;
});
