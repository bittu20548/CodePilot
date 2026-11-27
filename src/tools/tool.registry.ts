
import { listFilesTool } from "./list-files.tool";
import { readFileTool } from "./read-file.tool";
import { searchCodeTool } from "./search-code.tool";
import { previewFileEditTool } from "./preview-file-edit.tool";
import { applyFileEditTool } from "./apply-file-edit.tool";
import { runTestsTool } from "./run-tests.tool";
import { proposeFileEditTool } from "./propose-file-edit.tool";
import { proposeChangePlanTool } from "./propose-change-plan.tool";
import { analyzeTestFailureTool } from "./analyze-test-failure.tool";
import { projectAnalyzerTool } from "./project-analyzer.tool";
import { dependencyAnalyzerTool } from "./dependency-analyzer.tool";
import { entryPointAnalyzerTool } from "./entry-point-analyzer.tool";
import { importExportAnalyzerTool } from "./import-export-analyzer.tool";
import { repositoryAnalyzerTool } from "./repository-analyzer.tool";
import { semanticSearchTool } from "./semantic-search.tool";
import type { ToolExecutionOptions } from "./tool.types";

interface ToolDefinition {
  name: string;
  description: string;
  schema: {
    parse: (input: unknown) => unknown;
  };
  execute: (input: unknown, options?: ToolExecutionOptions) => Promise<unknown>;
}

const tools = new Map<string, ToolDefinition>();

// Basic filesystem tools
tools.set(listFilesTool.name, listFilesTool);
tools.set(readFileTool.name, readFileTool);
tools.set(searchCodeTool.name, searchCodeTool);

// Testing tools
tools.set(runTestsTool.name, runTestsTool);
tools.set(analyzeTestFailureTool.name, analyzeTestFailureTool);

// File editing tools
tools.set(previewFileEditTool.name, previewFileEditTool);
tools.set(applyFileEditTool.name, applyFileEditTool);
tools.set(proposeFileEditTool.name, proposeFileEditTool);
tools.set(proposeChangePlanTool.name, proposeChangePlanTool);

// Repository intelligence tools
tools.set(projectAnalyzerTool.name, projectAnalyzerTool);
tools.set(dependencyAnalyzerTool.name, dependencyAnalyzerTool);
tools.set(entryPointAnalyzerTool.name, entryPointAnalyzerTool);
tools.set(importExportAnalyzerTool.name, importExportAnalyzerTool);
tools.set(repositoryAnalyzerTool.name, repositoryAnalyzerTool);
tools.set(semanticSearchTool.name, semanticSearchTool);

export async function executeTool(
  name: string,
  input: unknown,
  options: ToolExecutionOptions = {}
): Promise<unknown> {
  const tool = tools.get(name);

  if (!tool) {
    throw new Error(`Unknown tool: ${name}`);
  }

  const validatedInput = tool.schema.parse(input);

  return tool.execute(validatedInput, options);
}

export function getAvailableTools() {
  return Array.from(tools.values()).map((tool) => ({
    name: tool.name,
    description: tool.description,
    parameters: tool.schema,
  }));
}
