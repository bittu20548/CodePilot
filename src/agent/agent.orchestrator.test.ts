import test from "node:test";
import assert from "node:assert/strict";

import {
  runAgentLoop,
  MAX_TOOL_CALLS,
  LLMTimeoutError,
  chatWithTimeout,
} from "./agent.orchestrator";

import type { ChatMessage } from "../providers/llm.provider";

function toolResponse(
  tool: string,
  input: Record<string, unknown>
) {
  return {
    model: "fake-model",
    content: JSON.stringify({
      action: "tool",
      tool,
      input,
    }),
  };
}

test("creates a recognizable LLM timeout error", () => {
  const error = new LLMTimeoutError(90_000);

  assert.ok(error instanceof Error);
  assert.ok(error instanceof LLMTimeoutError);
  assert.equal(error.name, "LLMTimeoutError");
  assert.equal(
    error.message,
    "LLM request timed out after 90000 ms"
  );
});

test("executes no more than five tool calls", async () => {
  const responses = [
    toolResponse("list_files", {
      path: "demo-project",
    }),
    toolResponse("search_code", {
      path: "demo-project",
      query: "alpha",
    }),
    toolResponse("search_code", {
      path: "demo-project",
      query: "beta",
    }),
    toolResponse("read_file", {
      path: "demo-project/a.js",
    }),
    toolResponse("read_file", {
      path: "demo-project/b.js",
    }),
  ];

  let llmCalls = 0;
  let executedToolCalls = 0;

  const llm = {
    chat: async (_messages: ChatMessage[]) => {
      llmCalls++;

      const response = responses.shift();

      if (response) {
        return response;
      }

      return {
        model: "fake-model",
        content: "Synthesis completed after five tool calls.",
      };
    },
  };

  const result = await runAgentLoop({
    llm,
    conversation: [],
    message: "Inspect the project",
    workspace: "demo-project",

    runTool: async (tool, input) => {
      executedToolCalls++;

      return {
        tool,
        input,
        result: { success: true },
      };
    },

    prepareToolResult: (_tool, value) => value,

    serializeObservation: (value) =>
      JSON.stringify(value),

    buildSynthesisMessages: () => [
      {
        role: "user",
        content: "Summarize the observations",
      },
    ],

    validateFinalAnswer: (content) => content,
  });

  assert.equal(MAX_TOOL_CALLS, 5);
  assert.equal(executedToolCalls, 5);
  assert.equal(result.observations.length, 5);
  assert.equal(result.toolsUsed.length, 5);
  assert.equal(llmCalls, 6);

  assert.equal(
    result.finalAnswer,
    "Synthesis completed after five tool calls."
  );
});

test("stops immediately when the model returns a final answer", async () => {
  let executedToolCalls = 0;
  let llmCalls = 0;

  const result = await runAgentLoop({
    llm: {
      chat: async () => {
        llmCalls++;

        return {
          model: "fake-model",
          content: JSON.stringify({
            action: "final",
            answer: "Task completed.",
          }),
        };
      },
    },

    conversation: [],
    message: "Explain the project",
    workspace: "demo-project",

    runTool: async (tool, input) => {
      executedToolCalls++;

      return {
        tool,
        input,
        result: {},
      };
    },

    prepareToolResult: (_tool, value) => value,

    serializeObservation: (value) =>
      JSON.stringify(value),

    buildSynthesisMessages: () => {
      throw new Error("Synthesis should not run");
    },

    validateFinalAnswer: (content) => content,
  });

  assert.equal(llmCalls, 1);
  assert.equal(executedToolCalls, 0);
  assert.equal(result.finalAnswer, "Task completed.");
  assert.equal(result.observations.length, 0);
});

test("requires successful tool evidence before accepting a final answer", async () => {
  const responses = [
    {
      model: "fake-model",
      content: JSON.stringify({
        action: "final",
        answer: "Unsupported answer.",
      }),
    },
    toolResponse("list_files", {
      path: "demo-project",
    }),
    {
      model: "fake-model",
      content: JSON.stringify({
        action: "final",
        answer: "Verified workspace overview.",
      }),
    },
  ];

  let toolCalls = 0;
  let llmCalls = 0;

  const result = await runAgentLoop({
    llm: {
      chat: async () => {
        llmCalls++;

        const response = responses.shift();

        if (!response) {
          throw new Error("Unexpected LLM call");
        }

        return response;
      },
    },

    conversation: [],
    message: "Overview of workspace",
    workspace: "demo-project",
    requireToolCall: true,

    runTool: async (tool, input) => {
      toolCalls++;

      return {
        tool,
        input,
        result: { files: ["index.js"] },
      };
    },

    prepareToolResult: (_tool, value) => value,
    serializeObservation: JSON.stringify,

    buildSynthesisMessages: () => {
      throw new Error("Synthesis should not run");
    },

    validateFinalAnswer: (content) => content,
  });

  assert.equal(llmCalls, 3);
  assert.equal(toolCalls, 1);
  assert.equal(result.observations.length, 1);

  assert.equal(
    result.finalAnswer,
    "Verified workspace overview."
  );
});

test("returns a safe fallback when all tool calls fail", async () => {
  let llmCalls = 0;
  let toolCalls = 0;

  const result = await runAgentLoop({
    llm: {
      chat: async () => {
        const query = `query-${llmCalls++}`;

        return toolResponse("search_code", {
          path: "demo-project",
          query,
        });
      },
    },

    conversation: [],
    message: "Inspect workspace",
    workspace: "demo-project",
    requireToolCall: true,

    runTool: async (tool, input) => {
      toolCalls++;

      return {
        tool,
        input,
        error: "Simulated tool failure",
      };
    },

    prepareToolResult: (_tool, value) => value,
    serializeObservation: JSON.stringify,

    buildSynthesisMessages: () => {
      throw new Error("Synthesis must not run without evidence");
    },

    validateFinalAnswer: (content) => content,
  });

  assert.equal(llmCalls, MAX_TOOL_CALLS);
  assert.equal(toolCalls, MAX_TOOL_CALLS);
  assert.equal(result.observations.length, MAX_TOOL_CALLS);
  assert.equal(result.toolsUsed.length, 0);

  assert.equal(
    result.finalAnswer,
    "I could not gather verified workspace evidence, so I cannot provide a reliable answer."
  );
});

test("does not execute an identical tool action twice", async () => {
  const repeatedAction = toolResponse("list_files", {
    path: "demo-project",
  });

  const responses = [
    repeatedAction,
    repeatedAction,
    {
      model: "fake-model",
      content: JSON.stringify({
        action: "final",
        answer: "Workspace inspected successfully.",
      }),
    },
  ];

  let llmCalls = 0;
  let toolCalls = 0;

  const result = await runAgentLoop({
    llm: {
      chat: async () => {
        llmCalls++;

        const response = responses.shift();

        if (!response) {
          throw new Error("Unexpected LLM call");
        }

        return response;
      },
    },

    conversation: [],
    message: "List workspace files",
    workspace: "demo-project",
    requireToolCall: true,

    runTool: async (tool, input) => {
      toolCalls++;

      return {
        tool,
        input,
        result: { files: ["index.js"] },
      };
    },

    prepareToolResult: (_tool, value) => value,
    serializeObservation: JSON.stringify,

    buildSynthesisMessages: () => {
      throw new Error("Synthesis should not run");
    },

    validateFinalAnswer: (content) => content,
  });

  assert.equal(llmCalls, 3);
  assert.equal(toolCalls, 1);
  assert.equal(result.observations.length, 1);

  assert.equal(
    result.finalAnswer,
    "Workspace inspected successfully."
  );
});

test("records a timeout when a tool takes too long", async () => {
  let llmCalls = 0;

  const result = await runAgentLoop({
    llm: {
      chat: async () => {
        llmCalls++;

        if (llmCalls === 1) {
          return {
            model: "fake-model",
            content: JSON.stringify({
              action: "tool",
              tool: "list_files",
              input: { path: "demo-project" },
            }),
          };
        }

        return {
          model: "fake-model",
          content: JSON.stringify({
            action: "final",
            answer: "The tool timed out.",
          }),
        };
      },
    },

    conversation: [],
    message: "Inspect the workspace",
    workspace: "demo-project",
    requireToolCall: false,
    toolTimeoutMs: 10,

    runTool: async (tool, input) => {
      await new Promise((resolve) =>
        setTimeout(resolve, 100)
      );

      return {
        tool,
        input,
        result: { files: ["index.js"] },
      };
    },

    prepareToolResult: (_tool, value) => value,
    serializeObservation: JSON.stringify,

    buildSynthesisMessages: () => [
      {
        role: "user",
        content: "Summarize",
      },
    ],

    validateFinalAnswer: (content) => content,
  });

  assert.equal(result.observations.length, 1);

  assert.match(
    result.observations[0].error ?? "",
    /timed out after 10 ms/
  );

  assert.equal(result.toolsUsed.length, 0);
  assert.equal(result.finalAnswer, "The tool timed out.");
});


test("retries one malformed model response without consuming a tool call", async () => {
  const responses = [
    { model: "fake-model", content: "This is not JSON" },
    toolResponse("list_files", { path: "demo-project" }),
    {
      model: "fake-model",
      content: JSON.stringify({
        action: "final",
        answer: "Repository inspected.",
      }),
    },
  ];

  let llmCalls = 0;
  let toolCalls = 0;

  const result = await runAgentLoop({
    llm: {
      chat: async () => {
        llmCalls++;
        const response = responses.shift();
        if (!response) throw new Error("Unexpected LLM call");
        return response;
      },
    },
    conversation: [],
    message: "Inspect the project",
    workspace: "demo-project",
    requireToolCall: true,
    runTool: async (tool, input) => {
      toolCalls++;
      return { tool, input, result: { files: ["index.js"] } };
    },
    prepareToolResult: (_tool, value) => value,
    serializeObservation: JSON.stringify,
    buildSynthesisMessages: () => {
      throw new Error("Synthesis should not run");
    },
    validateFinalAnswer: (content) => content,
  });

  assert.equal(llmCalls, 3);
  assert.equal(toolCalls, 1);
  assert.deepEqual(result.toolsUsed, ["list_files"]);
  assert.equal(result.finalAnswer, "Repository inspected.");
});

test("returns a safe fallback when the model remains malformed after retry", async () => {
  let llmCalls = 0;
  let toolCalls = 0;

  const result = await runAgentLoop({
    llm: {
      chat: async () => {
        llmCalls++;
        return { model: "fake-model", content: "Still not JSON" };
      },
    },
    conversation: [],
    message: "Inspect the project",
    workspace: "demo-project",
    requireToolCall: true,
    runTool: async (tool, input) => {
      toolCalls++;
      return { tool, input, result: {} };
    },
    prepareToolResult: (_tool, value) => value,
    serializeObservation: JSON.stringify,
    buildSynthesisMessages: () => {
      throw new Error("Synthesis must not run without evidence");
    },
    validateFinalAnswer: (content) => content,
  });

  assert.equal(llmCalls, 2);
  assert.equal(toolCalls, 0);
  assert.equal(result.observations.length, 0);
  assert.equal(
    result.finalAnswer,
    "I could not gather verified workspace evidence, so I cannot provide a reliable answer."
  );
});

test("aborts an LLM request when the configured timeout expires", async () => {
  let capturedSignal: AbortSignal | undefined;

  const operation = runAgentLoop({
    llm: {
      chat: async (_messages, options) => {
        capturedSignal = options?.signal;

        // Simulate a request that never completes on its own.
        return new Promise(() => {});
      },
    },

    conversation: [],
    message: "Inspect the workspace",
    workspace: "demo-project",
    llmTimeoutMs: 10,

    runTool: async (tool, input) => ({
      tool,
      input,
      result: {},
    }),

    prepareToolResult: (_tool, value) => value,
    serializeObservation: JSON.stringify,
    buildSynthesisMessages: () => [],
    validateFinalAnswer: (content) => content,
  });

  await assert.rejects(
    operation,
    /LLM request timed out after 10 ms/
  );

  assert.ok(capturedSignal);
  assert.equal(capturedSignal.aborted, true);
});

test("aborts an LLM synthesis request when its timeout expires", async () => {
  let llmCalls = 0;
  let synthesisSignal: AbortSignal | undefined;

  const operation = runAgentLoop({
    llm: {
      chat: async (_messages, options) => {
        llmCalls++;

        if (llmCalls <= 2) {
          return {
            model: "fake-model",
            content: "Invalid response",
          };
        }

        synthesisSignal = options?.signal;
        return new Promise(() => {});
      },
    },

    conversation: [],
    message: "Inspect the workspace",
    workspace: "demo-project",
    llmTimeoutMs: 10,

    runTool: async (tool, input) => ({
      tool,
      input,
      result: {},
    }),

    prepareToolResult: (_tool, value) => value,
    serializeObservation: JSON.stringify,
    buildSynthesisMessages: () => [
      { role: "user", content: "Summarize evidence" },
    ],
    validateFinalAnswer: (content) => content,
  });

  await assert.rejects(
    operation,
    /LLM request timed out after 10 ms/
  );

  assert.equal(llmCalls, 3);
  assert.ok(synthesisSignal);
  assert.equal(synthesisSignal.aborted, true);
});


test("aborts an LLM request when an external signal is cancelled", async () => {
  const controller = new AbortController();
  let capturedSignal: AbortSignal | undefined;

  const operation = chatWithTimeout(
    {
      chat: async (_messages, options) => {
        capturedSignal = options?.signal;
        return new Promise(() => {});
      },
    },
    [{ role: "user", content: "Explain this code" }],
    180_000,
    { signal: controller.signal }
  );

  controller.abort(new Error("Client disconnected"));

  await assert.rejects(
    operation,
    /Client disconnected/
  );

  assert.ok(capturedSignal);
  assert.equal(capturedSignal.aborted, true);
});


test("rejects an already-aborted external signal before calling the LLM", async () => {
  const controller = new AbortController();
  controller.abort(new Error("Client disconnected"));

  let chatCalled = false;

  await assert.rejects(
    chatWithTimeout(
      {
        chat: async () => {
          chatCalled = true;
          return { content: "unexpected", model: "test-model" };
        },
      },
      [{ role: "user", content: "Explain this code" }],
      180_000,
      { signal: controller.signal }
    ),
    /Client disconnected/
  );

  assert.equal(chatCalled, false);
});


test("propagates external cancellation into an active tool and stops the agent loop", async () => {
  const controller = new AbortController();
  let toolSignal: AbortSignal | undefined;
  let llmCalls = 0;

  const operation = runAgentLoop({
    llm: {
      chat: async () => {
        llmCalls++;
        return toolResponse("list_files", { path: "demo-project" });
      },
    },
    conversation: [],
    message: "Inspect the workspace",
    workspace: "demo-project",
    signal: controller.signal,
    runTool: async (tool, input, signal) => {
      toolSignal = signal;
      return new Promise((_, reject) => {
        signal?.addEventListener("abort", () => {
          reject(signal.reason);
        }, { once: true });
      });
    },
    prepareToolResult: (_tool, value) => value,
    serializeObservation: JSON.stringify,
    buildSynthesisMessages: () => {
      throw new Error("Synthesis must not run after cancellation");
    },
    validateFinalAnswer: (content) => content,
  });

  setTimeout(() => {
    controller.abort(new Error("Client disconnected"));
  }, 10);

  await assert.rejects(operation, /Client disconnected/);

  assert.ok(toolSignal);
  assert.equal(toolSignal.aborted, true);
  assert.equal(llmCalls, 1);
});

test("rejects an already-aborted agent request before calling the LLM", async () => {
  const controller = new AbortController();
  controller.abort(new Error("Client disconnected"));

  let llmCalls = 0;

  await assert.rejects(
    runAgentLoop({
      llm: {
        chat: async () => {
          llmCalls++;
          return { model: "fake-model", content: "{}" };
        },
      },
      conversation: [],
      message: "Inspect the workspace",
      workspace: "demo-project",
      signal: controller.signal,
      runTool: async (tool, input) => ({ tool, input, result: {} }),
      prepareToolResult: (_tool, value) => value,
      serializeObservation: JSON.stringify,
      buildSynthesisMessages: () => [],
      validateFinalAnswer: (content) => content,
    }),
    /Client disconnected/
  );

  assert.equal(llmCalls, 0);
});
