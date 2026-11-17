
import { listFilesTool } from "./list-files.tool";
import { readFileTool } from "./read-file.tool";
import { searchCodeTool } from "./search-code.tool";
import { entryPointAnalyzerTool } from "./entry-point-analyzer.tool";

const tools = new Map<string, {
  name: string;
  description: string;
  schema: {
    parse: (input: unknown) => unknown;
  };
  execute: (input: unknown) => Promise<unknown>;
}>();

tools.set(listFilesTool.name, listFilesTool);
tools.set(readFileTool.name, readFileTool);
tools.set(searchCodeTool.name, searchCodeTool);
tools.set(entryPointAnalyzerTool.name, entryPointAnalyzerTool);
export async function executeTool(
  name: string,
  input: unknown
) {
  const tool = tools.get(name);

  if (!tool) {
    throw new Error(`Unknown tool: ${name}`);
  }

  const validatedInput = tool.schema.parse(input);

  return tool.execute(validatedInput);
}

export function getAvailableTools() {
  return Array.from(tools.values()).map((tool) => ({
    name: tool.name,
    description: tool.description,
    parameters: tool.schema,
    
  }));
}
