import type { ChatMessage } from "../providers/llm.provider";

const FOLLOW_UP_PATTERN =
  /^(what|why|how|when|where|which|can you|could you|tell me more|explain more|elaborate|and|also|what about|does it|is it|show me)\b/i;

export function resolveConversationContext(
  message: string,
  history: ChatMessage[]
): string {
  const trimmedMessage = message.trim();

  if (history.length === 0 || !FOLLOW_UP_PATTERN.test(trimmedMessage)) {
    return trimmedMessage;
  }

  const previousUserMessage = [...history]
    .reverse()
    .find(
      (item) =>
        item.role === "user" &&
        item.content.trim() !== trimmedMessage
    );

  if (!previousUserMessage) {
    return trimmedMessage;
  }

  return [
    "Previous user request:",
    previousUserMessage.content,
    "",
    "Current follow-up request:",
    trimmedMessage,
    "",
    "Answer the current follow-up using the previous request as context.",
  ].join("\n");
}
