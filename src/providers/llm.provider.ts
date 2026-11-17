
export type MessageRole = "system" | "user" | "assistant";

export interface ChatMessage {
  role: MessageRole;
  content: string;
}

export interface ChatResult {
  content: string;
  model: string;
}

export interface LLMProvider {
  chat(messages: ChatMessage[]): Promise<ChatResult>;

  stream(
    messages: ChatMessage[],
    signal?: AbortSignal
  ): AsyncGenerator<string>;
}
