
import { chunkCode } from "../retrieval/code-chunker";
import { VectorStore } from "../retrieval/vector-store";
import { OllamaEmbeddingProvider } from "../providers/ollama-embedding.provider";

async function main() {
  const embeddingProvider = new OllamaEmbeddingProvider();

  const vectorStore = new VectorStore();

  // Sample repository files.
  const userSource = `
const users = [
  { id: 1, name: "Anurag" },
  { id: 2, name: "Rahul" }
];

function getUsers() {
  return users;
}

function addUser(user) {
  users.push(user);
}
`;

  const indexSource = `
const { getUsers } = require("./user");

function displayUsers() {
  console.log(getUsers());
}

displayUsers();
`;

  // Convert source code into chunks.
  const userChunks = chunkCode(userSource, "user.js");
  const indexChunks = chunkCode(indexSource, "index.js");

  const allChunks = [
    ...userChunks,
    ...indexChunks,
  ];

  console.log("Total code chunks:", allChunks.length);

  // Generate and store embeddings.
  console.log("\nGenerating embeddings...");

  await vectorStore.addChunks(
    allChunks,
    embeddingProvider
  );

  console.log("Stored vectors:", vectorStore.size);

  // Search using a natural language question.
  const query =
    "Where is the logic that retrieves users?";

  console.log("\nSearching:", query);

  const results = await vectorStore.search(
    query,
    embeddingProvider,
    3
  );

  console.log("\n========== SEARCH RESULTS ==========");

  for (const result of results) {
    console.log("\nFile:", result.filePath);
    console.log("Lines:", `${result.startLine}-${result.endLine}`);
    console.log("Type:", result.type);
    console.log("Similarity:", result.score.toFixed(4));
    console.log("Code:\n", result.content);
  }

  console.log("\n====================================");
}

main().catch((error) => {
  console.error("Vector store test failed:", error);
  process.exitCode = 1;
});
