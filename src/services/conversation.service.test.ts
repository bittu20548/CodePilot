import test from "node:test";
import assert from "node:assert/strict";

import { prisma } from "../lib/prisma";
import {
  createConversation,
  saveMessage,
  getConversationHistory,
} from "./conversation.service";

const mockedPrisma = prisma as any;

test("creates a conversation for a workspace", async () => {
  const original = prisma.conversation.create;

  mockedPrisma.conversation.create = async ({ data }: any) => ({
    id: "conversation-1",
    ...data,
  });

  try {
    const result = await createConversation("demo-project", "Test chat");

    assert.equal(result.id, "conversation-1");
    assert.equal(result.workspace, "demo-project");
    assert.equal(result.title, "Test chat");
  } finally {
    mockedPrisma.conversation.create = original;
  }
});

test("rejects an empty workspace", async () => {
  await assert.rejects(
    createConversation("   "),
    /Workspace is required/
  );
});

test("rejects empty message content", async () => {
  await assert.rejects(
    saveMessage(
      "conversation-1",
      "demo-project",
      "user",
      "   "
    ),
    /Message content cannot be empty/
  );
});

test("saves a message only when conversation belongs to workspace", async () => {
  const originalFind = prisma.conversation.findFirst;
  const originalCreate = prisma.conversationMessage.create;

  mockedPrisma.conversation.findFirst = async () => ({
    id: "conversation-1",
  });

  mockedPrisma.conversationMessage.create = async ({ data }: any) => ({
    id: "message-1",
    ...data,
  });

  try {
    const result = await saveMessage(
      "conversation-1",
      "demo-project",
      "user",
      "Explain semantic search"
    );

    assert.equal(result.id, "message-1");
    assert.equal(result.role, "user");
    assert.equal(result.content, "Explain semantic search");
  } finally {
    mockedPrisma.conversation.findFirst = originalFind;
    mockedPrisma.conversationMessage.create = originalCreate;
  }
});

test("rejects saving a message to another workspace", async () => {
  const original = prisma.conversation.findFirst;

  mockedPrisma.conversation.findFirst = async () => null;

  try {
    await assert.rejects(
      saveMessage(
        "conversation-1",
        "another-project",
        "user",
        "Hello"
      ),
      /Conversation not found in this workspace/
    );
  } finally {
    mockedPrisma.conversation.findFirst = original;
  }
});

test("rejects invalid history limits", async () => {
  await assert.rejects(
    getConversationHistory("conversation-1", "demo-project", 101),
    /History limit must be between 1 and 100/
  );
});

test("returns conversation messages in chronological order", async () => {
  const originalFind = prisma.conversation.findFirst;
  const originalMessages = prisma.conversationMessage.findMany;

  const messages = [
    { id: "message-2", content: "Second" },
    { id: "message-1", content: "First" },
  ];

  mockedPrisma.conversation.findFirst = async () => ({
    id: "conversation-1",
  });

  mockedPrisma.conversationMessage.findMany = async () => messages;

  try {
    const result = await getConversationHistory(
      "conversation-1",
      "demo-project"
    );

    assert.deepEqual(
      result.map((message: any) => message.content),
      ["First", "Second"]
    );
  } finally {
    mockedPrisma.conversation.findFirst = originalFind;
    mockedPrisma.conversationMessage.findMany = originalMessages;
  }
});
