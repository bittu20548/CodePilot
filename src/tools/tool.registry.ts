
import { listFilesTool } from "./list-files.tool";

const tools = new Map([
  [listFilesTool.name, listFilesTool],
]);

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
