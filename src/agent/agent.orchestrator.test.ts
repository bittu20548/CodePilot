import test from "node:test";
import assert from "node:assert/strict";

import {
  runAgentLoop,
  MAX_TOOL_CALLS,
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
