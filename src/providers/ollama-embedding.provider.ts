
import { env } from "../config/env";
import type { EmbeddingProvider } from "./embedding.provider";

interface OllamaEmbeddingResponse {
  embedding?: number[];
}

export class OllamaEmbeddingProvider
  implements EmbeddingProvider {

  async embed(text: string): Promise<number[]> {
    if (!text.trim()) {
      throw new Error("Embedding input cannot be empty");
    }

    const response = await fetch(
      `${env.OLLAMA_BASE_URL}/api/embeddings`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: env.OLLAMA_EMBEDDING_MODEL,
          prompt: text,
        }),
        signal: AbortSignal.timeout(120000),
      }
    );

    if (!response.ok) {
      const errorBody = await response.text();

      throw new Error(
        `Ollama embedding error: ${response.status} ${errorBody}`
      );
    }

    const data = await response.json() as OllamaEmbeddingResponse;

    if (
      !Array.isArray(data.embedding) ||
      data.embedding.length === 0 ||
      !data.embedding.every(Number.isFinite)
    ) {
      throw new Error("Invalid embedding returned by Ollama");
    }

    return data.embedding;
  }
}
