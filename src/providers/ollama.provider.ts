
import { env } from "../config/env";
import {
  LLMProvider,
  ChatMessage,
  ChatResult,
  ChatOptions,
} from "./llm.provider";

interface OllamaChunk {
  message?: {
    content?: string;
  };
  done?: boolean;
}

export class OllamaProvider implements LLMProvider {
  async chat(
    messages: ChatMessage[],
    options: ChatOptions = {}
  ): Promise<ChatResult> {
    const {
      format = "json",
      temperature = 0.1,
      numPredict = 256,
      numCtx,
      signal,
    } = options;

    const response = await fetch(
      `${env.OLLAMA_BASE_URL}/api/chat`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: env.OLLAMA_MODEL,
          messages,
          stream: false,
          ...(format === "json" ? { format: "json" } : {}),
          options: {
            temperature,
            num_predict: numPredict,
            ...(numCtx ? { num_ctx: numCtx } : {}),
          },
        }),
        signal: signal ?? AbortSignal.timeout(180000),
      }
    );

    if (!response.ok) {
      throw new Error(
        `Ollama error: ${response.status} ${response.statusText}`
      );
    }

    const data = await response.json() as {
      model: string;
      message: {
        content: string;
      };
    };

    return {
      content: data.message.content,
      model: data.model,
    };
  }

  async *stream(
    messages: ChatMessage[],
    signal?: AbortSignal
  ): AsyncGenerator<string> {
    const response = await fetch(
      `${env.OLLAMA_BASE_URL}/api/chat`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: env.OLLAMA_MODEL,
          messages,
          stream: true,
          options: {
            temperature: 0.1,
            num_predict: 256,
          },
        }),
        signal: signal ?? AbortSignal.timeout(180000),
      }
    );

    if (!response.ok) {
      throw new Error(
        `Ollama streaming error: ${response.status}`
      );
    }

    if (!response.body) {
      throw new Error(
        "Ollama returned an empty response stream"
      );
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();

    let buffer = "";

    try {
      while (true) {
        const { done, value } = await reader.read();

        if (done) break;

        buffer += decoder.decode(value, {
          stream: true,
        });

        let newlineIndex: number;

        while (
          (newlineIndex = buffer.indexOf("\n")) !== -1
        ) {
          const line = buffer
            .slice(0, newlineIndex)
            .trim();

          buffer = buffer.slice(newlineIndex + 1);

          if (!line) continue;

          const chunk = JSON.parse(line) as OllamaChunk;

          if (chunk.message?.content) {
            yield chunk.message.content;
          }

          if (chunk.done) return;
        }
      }

      buffer += decoder.decode();

      if (buffer.trim()) {
        const chunk = JSON.parse(buffer) as OllamaChunk;

        if (chunk.message?.content) {
          yield chunk.message.content;
        }
      }
    } finally {
      reader.releaseLock();
    }
  }
}
