import { env } from "../config/env";
import {
  LLMProvider,
  ChatMessage,
  ChatResult,
} from "./llm.provider";

export class OllamaProvider implements LLMProvider {
  async chat(messages: ChatMessage[]): Promise<ChatResult> {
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
        }),

        signal: AbortSignal.timeout(120000),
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
}