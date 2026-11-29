import type { ChatMessage, ChatOptions, LLMProvider } from "../providers/llm.provider";
import { parseAgentAction } from "./agent.utils";

export const MAX_TOOL_CALLS = 5;

export interface ToolObservation {
  tool: string;
  input: Record<string, unknown>;
  result?: unknown;
  error?: string;
}

interface AgentOrchestratorOptions {
  llm: Pick<LLMProvider, "chat">;
  conversation: ChatMessage[];
  message: string;
  workspace: string;
  requireToolCall?: boolean;
  signal?: AbortSignal;
  toolTimeoutMs?: number;
  llmTimeoutMs?: number;

  runTool: (
    tool: string,
    input: Record<string, unknown>,
    signal?: AbortSignal
  ) => Promise<ToolObservation>;

  prepareToolResult: (
    tool: string,
    result: unknown
  ) => unknown;

  serializeObservation: (result: unknown) => string;

  buildSynthesisMessages: (
    message: string,
    workspace: string,
    observations: ToolObservation[]
  ) => ChatMessage[];

  validateFinalAnswer: (content: string) => string;
}

export interface AgentOrchestratorResult {
  finalAnswer: string;
  model: string;
  observations: ToolObservation[];
  toolsUsed: string[];
}

export class LLMTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`LLM request timed out after ${timeoutMs} ms`);
    this.name = "LLMTimeoutError";
  }
}

export const DEFAULT_TOOL_TIMEOUT_MS = 30_000;
export const DEFAULT_LLM_TIMEOUT_MS = 90_000;

export async function chatWithTimeout(
  llm: Pick<LLMProvider, "chat">,
  messages: ChatMessage[],
  timeoutMs: number,
  options: ChatOptions = {}
) {
  const controller = new AbortController();
  const externalSignal = options.signal;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let abortHandler: (() => void) | undefined;

  if (externalSignal?.aborted) {
    throw externalSignal.reason ?? new Error("LLM request aborted");
  }

  try {
    const cancellation = new Promise<never>((_, reject) => {
      if (!externalSignal) return;

      abortHandler = () => {
        const reason =
          externalSignal.reason ?? new Error("LLM request aborted");

        controller.abort(reason);
        reject(reason);
      };

      if (externalSignal.aborted) {
        abortHandler();
      } else {
        externalSignal.addEventListener("abort", abortHandler, {
          once: true,
        });
      }
    });

    return await Promise.race([
      llm.chat(messages, {
        ...options,
        signal: controller.signal,
      }),
      cancellation,
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => {
          const error = new LLMTimeoutError(timeoutMs);
          controller.abort(error);
          reject(error);
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timeout) {
      clearTimeout(timeout);
    }

    if (externalSignal && abortHandler) {
      externalSignal.removeEventListener("abort", abortHandler);
    }
  }
}

async function withTimeout<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<T> {
  const controller = new AbortController();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let abortHandler: (() => void) | undefined;

  if (externalSignal?.aborted) {
    throw externalSignal.reason ?? new Error("Operation aborted");
  }

  try {
    const cancellation = new Promise<never>((_, reject) => {
      if (!externalSignal) return;

      abortHandler = () => {
        const reason =
          externalSignal.reason ?? new Error("Operation aborted");

        controller.abort(reason);
        reject(reason);
      };

      if (externalSignal.aborted) {
        abortHandler();
      } else {
        externalSignal.addEventListener("abort", abortHandler, {
          once: true,
        });
      }
    });

    return await Promise.race([
      operation(controller.signal),
      cancellation,
      new Promise<T>((_, reject) => {
        timeout = setTimeout(() => {
          const error = new Error(
            `Tool execution timed out after ${timeoutMs} ms`
          );

          controller.abort(error);
          reject(error);
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timeout) {
      clearTimeout(timeout);
    }

    if (externalSignal && abortHandler) {
      externalSignal.removeEventListener("abort", abortHandler);
    }
  }
}

export async function runAgentLoop(
  options: AgentOrchestratorOptions
): Promise<AgentOrchestratorResult> {
  const {
    llm,
    conversation,
    message,
    workspace,
    requireToolCall = false,
    signal,
    toolTimeoutMs = DEFAULT_TOOL_TIMEOUT_MS,
    llmTimeoutMs = DEFAULT_LLM_TIMEOUT_MS,
    runTool,
    prepareToolResult,
    serializeObservation,
    buildSynthesisMessages,
    validateFinalAnswer,
  } = options;

  const observations: ToolObservation[] = [];
  const toolsUsed: string[] = [];
  const executedActions = new Set<string>();

  let finalAnswer = "";
  let model = "unknown";
  let malformedResponseRetries = 0;

  for (let step = 0; step < MAX_TOOL_CALLS; step++) {
    if (signal?.aborted) {
      throw signal.reason ?? new Error("Agent request aborted");
    }

    const aiResult = await chatWithTimeout(
      llm,
      conversation,
      llmTimeoutMs,
      { signal }
    );

    model = aiResult.model;

    let action;

    try {
      action = parseAgentAction(aiResult.content);
    } catch {
      if (malformedResponseRetries < 1) {
        malformedResponseRetries++;

        conversation.push({
          role: "assistant",
          content: aiResult.content,
        });

        conversation.push({
          role: "user",
          content: `
Your previous response was invalid.
Return exactly one valid JSON object using the required agent format.
Choose only an available tool or provide a final answer.
Do not include Markdown fences or explanatory text outside the JSON object.
`,
        });

        // A formatting retry must not consume a tool-call slot.
        step--;
        continue;
      }

      // Do not execute anything from an invalid response.
      // Continue to synthesis only if verified tool evidence exists.
      break;
    }

    if (action.action === "final") {
      const hasSuccessfulObservation = observations.some(
        (observation) => !observation.error
      );

      if (requireToolCall && !hasSuccessfulObservation) {
        conversation.push({
          role: "user",
          content: `
You must use at least one available tool successfully before giving a final answer.
Do not guess or invent repository information.
Choose an appropriate tool and inspect the workspace.
`,
        });

        continue;
      }

      finalAnswer = validateFinalAnswer(action.answer);
      break;
    }

    const actionKey = JSON.stringify({
      tool: action.tool,
      input: action.input,
    });

    if (executedActions.has(actionKey)) {
      conversation.push({
        role: "user",
        content: `
You already executed this exact tool action.
Do not repeat it.
Use existing observations to provide a final answer.
`,
      });

      continue;
    }

    executedActions.add(actionKey);

    let observation: ToolObservation;

    try {
      observation = await withTimeout(
        (toolSignal) => runTool(action.tool, action.input, toolSignal),
        toolTimeoutMs,
        signal
      );
    } catch (error) {
      if (signal?.aborted) {
        throw signal.reason ?? new Error("Agent request aborted");
      }

      observation = {
        tool: action.tool,
        input: action.input,
        error:
          error instanceof Error
            ? error.message
            : "Unknown tool execution error",
      };
    }

    observations.push(observation);

    if (!observation.error) {
      toolsUsed.push(action.tool);
    }

    conversation.push({
      role: "assistant",
      content: aiResult.content,
    });

    conversation.push({
      role: "user",
      content: `
Tool observation:
${serializeObservation(
  observation.error
    ? { error: observation.error }
    : prepareToolResult(
        observation.tool,
        observation.result
      )
)}

Use this evidence to decide your next action.
`,
    });
  }

  if (
    !finalAnswer &&
    requireToolCall &&
    !observations.some((observation) => !observation.error)
  ) {
    finalAnswer =
      "I could not gather verified workspace evidence, so I cannot provide a reliable answer.";
  }

  if (!finalAnswer) {
    if (signal?.aborted) {
      throw signal.reason ?? new Error("Agent request aborted");
    }

    const synthesisMessages = buildSynthesisMessages(
      message,
      workspace,
      observations
    );

    const finalResult = await chatWithTimeout(
      llm,
      synthesisMessages,
      llmTimeoutMs,
      { signal }
    );

    model = finalResult.model;
    finalAnswer = validateFinalAnswer(finalResult.content);
  }

  return {
    finalAnswer,
    model,
    observations,
    toolsUsed,
  };
}
