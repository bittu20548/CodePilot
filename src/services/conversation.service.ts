import { prisma } from "../lib/prisma";
import type { MessageRole } from "../generated/prisma/client";

export class ConversationNotFoundError extends Error {
  constructor() {
    super("Conversation not found in this workspace");
    this.name = "ConversationNotFoundError";
  }
}

export async function createConversation(
  workspace: string,
  title?: string
) {
  if (!workspace.trim()) {
    throw new Error("Workspace is required");
  }

  return prisma.conversation.create({
    data: {
      workspace,
      title,
    },
  });
}

export async function saveMessage(
  conversationId: string,
  workspace: string,
  role: MessageRole,
  content: string
) {
  if (!content.trim()) {
    throw new Error("Message content cannot be empty");
  }

  const conversation = await prisma.conversation.findFirst({
    where: {
      id: conversationId,
      workspace,
    },
    select: {
      id: true,
    },
  });

  if (!conversation) {
    throw new ConversationNotFoundError();
  }

  return prisma.conversationMessage.create({
    data: {
      conversationId,
      role,
      content,
    },
  });
}

export async function getConversationHistory(
  conversationId: string,
  workspace: string,
  limit = 20
) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new Error("History limit must be between 1 and 100");
  }

  const conversation = await prisma.conversation.findFirst({
    where: {
      id: conversationId,
      workspace,
    },
    select: {
      id: true,
    },
  });

  if (!conversation) {
    throw new ConversationNotFoundError();
  }

  const messages = await prisma.conversationMessage.findMany({
    where: {
      conversationId,
    },
    orderBy: {
      createdAt: "desc",
    },
    take: limit,
  });

  return messages.reverse();
}
