import type { ChatMessage, LLMProvider } from "../providers/llm.provider";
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

  runTool: (
    tool: string,
    input: Record<string, unknown>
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

export async function runAgentLoop(
  options: AgentOrchestratorOptions
): Promise<AgentOrchestratorResult> {
  const {
    llm,
    conversation,
    message,
    workspace,
    requireToolCall = false,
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

  for (let step = 0; step < MAX_TOOL_CALLS; step++) {
    const aiResult = await llm.chat(conversation);

    model = aiResult.model;

    const action = parseAgentAction(aiResult.content);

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

    const observation = await runTool(
      action.tool,
      action.input
    );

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
    const synthesisMessages = buildSynthesisMessages(
      message,
      workspace,
      observations
    );

    const finalResult = await llm.chat(synthesisMessages);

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
