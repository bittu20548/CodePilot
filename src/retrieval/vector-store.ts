
import type { CodeChunk } from "./code-chunker";
import type { EmbeddingProvider } from "../providers/embedding.provider";
import { cosineSimilarity } from "./similarity";

interface StoredVector {
  id: string;
  filePath: string;
  startLine: number;
  endLine: number;
  content: string;
  type: CodeChunk["type"];
  embedding: number[];
}

export interface SearchResult {
  id: string;
  filePath: string;
  startLine: number;
  endLine: number;
  content: string;
  type: CodeChunk["type"];
  score: number;
}

export class VectorStore {
  private vectors = new Map<string, StoredVector>();

  // Generate and store embeddings for code chunks.
  async addChunks(
    chunks: CodeChunk[],
    embeddingProvider: EmbeddingProvider
  ): Promise<void> {
    for (const chunk of chunks) {
      const embedding = await embeddingProvider.embed(
        chunk.content
      );

      if (embedding.length === 0) {
        throw new Error(
          `Empty embedding generated for ${chunk.filePath}`
        );
      }

      const storedVector: StoredVector = {
        id: chunk.id,
        filePath: chunk.filePath,
        startLine: chunk.startLine,
        endLine: chunk.endLine,
        content: chunk.content,
        type: chunk.type,
        embedding,
      };

      // Same ID replaces the previous record.
      this.vectors.set(chunk.id, storedVector);
    }
  }

  // Search stored code using semantic similarity.
  async search(
    query: string,
    embeddingProvider: EmbeddingProvider,
    topK: number = 5
  ): Promise<SearchResult[]> {
    if (!query.trim()) {
      throw new Error("Search query cannot be empty");
    }

    if (!Number.isInteger(topK) || topK < 1) {
      throw new Error("topK must be a positive integer");
    }

    if (this.vectors.size === 0) {
      return [];
    }

    // Convert developer question into a vector.
    const queryEmbedding =
      await embeddingProvider.embed(query);

    // Compare query vector with stored code vectors.
    const results: SearchResult[] = [];

    for (const stored of this.vectors.values()) {
      const score = cosineSimilarity(
        queryEmbedding,
        stored.embedding
      );

      results.push({
        id: stored.id,
        filePath: stored.filePath,
        startLine: stored.startLine,
        endLine: stored.endLine,
        content: stored.content,
        type: stored.type,
        score,
      });
    }

    // Highest similarity first.
    results.sort((a, b) => b.score - a.score);

    return results.slice(0, topK);
  }

  // Get number of stored vectors.
  get size(): number {
    return this.vectors.size;
  }

  // Remove all stored vectors.
  clear(): void {
    this.vectors.clear();
  }
}
