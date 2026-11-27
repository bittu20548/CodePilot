import path from "node:path";

export type AgentAction =
  | {
      action: "tool";
      tool: string;
      input: Record<string, unknown>;
    }
  | {
      action: "final";
      answer: string;
    };

export const ALLOWED_TOOLS = new Set<string>([
  "list_files",
  "search_code",
  "read_file",
  "propose_file_edit",
  "propose_change_plan",
  "semantic_search",
  "analyze_repository",
]);

export function parseAgentAction(content: string): AgentAction {
  let parsed: unknown;

  try {
    parsed = JSON.parse(content.trim());
  } catch {
    const cleaned = content
      .replace(/```(?:json)?/gi, "")
      .trim();

    const match = cleaned.match(/\{[\s\S]*\}/);

    if (!match) {
      throw new Error("Model did not return valid JSON");
    }

    parsed = JSON.parse(match[0]);
  }

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    Array.isArray(parsed)
  ) {
    throw new Error("Invalid agent response");
  }

  const value = parsed as Record<string, unknown>;

  if (
    value.action === "final" &&
    typeof value.answer === "string"
  ) {
    return {
      action: "final",
      answer: value.answer,
    };
  }

  const selectedTool =
    value.action === "tool"
      ? value.tool
      : value.action;

  if (
    typeof selectedTool === "string" &&
    ALLOWED_TOOLS.has(selectedTool) &&
    typeof value.input === "object" &&
    value.input !== null &&
    !Array.isArray(value.input)
  ) {
    if (
      value.tool !== undefined &&
      value.tool !== selectedTool
    ) {
      throw new Error("Agent action and tool name do not match");
    }

    return {
      action: "tool",
      tool: selectedTool,
      input: value.input as Record<string, unknown>,
    };
  }

  throw new Error("Invalid agent action format");
}

export function validateToolPath(
  input: Record<string, unknown>,
  workspace: string
): void {
  const requestedPath = input.path;

  if (typeof requestedPath !== "string") {
    throw new Error("Tool requires a valid path");
  }

  const normalizedWorkspace = path.posix
    .normalize(workspace.replace(/\\/g, "/"))
    .replace(/\/$/, "");

  const normalizedRequested = path.posix.normalize(
    requestedPath.replace(/\\/g, "/")
  );

  if (
    path.posix.isAbsolute(normalizedRequested) ||
    (
      normalizedRequested !== normalizedWorkspace &&
      !normalizedRequested.startsWith(normalizedWorkspace + "/")
    )
  ) {
    throw new Error(
      "Tool path must remain inside the selected workspace"
    );
  }
}
