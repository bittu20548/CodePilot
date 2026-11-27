
export type MessageRole = "system" | "user" | "assistant";

export interface ChatMessage {
  role: MessageRole;
  content: string;
}

export interface ChatOptions {
  format?: "json" | "text";
  temperature?: number;
  numPredict?: number;
  numCtx?: number;
  signal?: AbortSignal;
}

export interface ChatResult {
  content: string;
  model: string;
}

export interface LLMProvider {
  chat(
    messages: ChatMessage[],
    options?: ChatOptions
  ): Promise<ChatResult>;

  stream(
    messages: ChatMessage[],
    signal?: AbortSignal
  ): AsyncGenerator<string>;
}
