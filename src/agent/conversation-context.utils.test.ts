import test from "node:test";
import assert from "node:assert/strict";
import { resolveConversationContext } from "./conversation-context.utils";
import type { ChatMessage } from "../providers/llm.provider";

test("adds previous user request to a contextual follow-up", () => {
  const history: ChatMessage[] = [
    { role: "user", content: "Explain the add function in math.js." },
    { role: "assistant", content: "The function returns a + b." },
  ];

  const result = resolveConversationContext(
    "What does it return?",
    history
  );

  assert.match(result, /Explain the add function in math\.js/);
  assert.match(result, /What does it return/);
});

test("does not change a standalone request", () => {
  const history: ChatMessage[] = [
    { role: "user", content: "Explain the add function." },
  ];

  assert.equal(
    resolveConversationContext("Find the multiply function.", history),
    "Find the multiply function."
  );
});

test("does not change a request when history is empty", () => {
  assert.equal(
    resolveConversationContext("What does it return?", []),
    "What does it return?"
  );
});

test("skips a previously saved copy of the current follow-up", () => {
  const history: ChatMessage[] = [
    { role: "user", content: "Explain the add function in math.js." },
    { role: "assistant", content: "The add function returns a + b." },
    {
      role: "user",
      content: "What function and file did I ask you to explain in my previous message?",
    },
    {
      role: "assistant",
      content: "I could not identify the requested source declaration.",
    },
  ];

  const result = resolveConversationContext(
    "What function and file did I ask you to explain in my previous message?",
    history
  );

  assert.match(result, /Explain the add function in math\.js/);
});
