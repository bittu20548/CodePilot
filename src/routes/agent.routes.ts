
import { Router } from "express";
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

import { OllamaProvider } from "../providers/ollama.provider";
import { executeTool } from "../tools/tool.registry";
import { resolveWorkspacePath } from "../security/workspace";
import type { ChatMessage } from "../providers/llm.provider";

const router = Router();
const llm = new OllamaProvider();

const requestSchema = z.object({
  message: z.string().min(1).max(10000),
  workspace: z.string().min(1).max(300).default("demo-project"),
  query: z.string().min(1).max(200).optional(),
});

// Extract a code identifier such as getUsers from the task.
function extractSearchTerm(message: string): string | null {
  const quoted = message.match(/["'`]([^"'`]+)["'`]/);

  if (quoted?.[1]) {
    return quoted[1];
  }

  const camelCase = message.match(
    /\b[a-z_$][a-zA-Z0-9_$]*[A-Z][a-zA-Z0-9_$]*\b/
  );

  if (camelCase) {
    return camelCase[0];
  }

  const snakeCase = message.match(
    /\b[a-zA-Z_$][a-zA-Z0-9_$]*_[a-zA-Z0-9_$]+\b/
  );

  return snakeCase?.[0] ?? null;
}

router.post("/", async (req, res) => {
  try {
    // 1. Validate request
    const parsed = requestSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Invalid request",
        details: parsed.error.issues,
      });
    }

    const { message, workspace, query } = parsed.data;

    // 2. Identify search term
    const searchTerm = query ?? extractSearchTerm(message);

    if (!searchTerm) {
      return res.status(400).json({
        success: false,
        error: "Could not identify a code symbol to search for.",
        hint: 'Provide a query field, for example: {"query":"getUsers"}',
      });
    }

    // 3. Validate selected workspace
    const safeWorkspace = await resolveWorkspacePath(workspace);
    const workspaceStats = await fs.stat(safeWorkspace);

    if (!workspaceStats.isDirectory()) {
      return res.status(400).json({
        success: false,
        error: "Workspace must be a directory",
      });
    }

    // 4. Search code
    const searchResult = await executeTool("search_code", {
      path: workspace,
      query: searchTerm,
      maxResults: 20,
    });

    const searchData = searchResult as {
      results?: Array<{
        file: string;
        line: number;
        content: string;
      }>;
      totalMatches?: number;
    };

    if (!searchData.results?.length) {
      return res.status(404).json({
        success: false,
        message: `No matches found for "${searchTerm}"`,
        searchResult,
      });
    }

    // 5. Find the matching file
    const filePath = searchData.results[0].file;

    const normalizedWorkspace = workspace.replace(/\\/g, "/");
    const normalizedFile = filePath.replace(/\\/g, "/");

    if (
      normalizedFile !== normalizedWorkspace &&
      !normalizedFile.startsWith(normalizedWorkspace + "/")
    ) {
      throw new Error("File is outside the selected workspace");
    }

    // 6. Read actual source code
    const fileContent = await executeTool("read_file", {
      path: filePath,
    }) as {
      content: string;
    };

    const sourceCode = fileContent.content.slice(0, 12000);

    // 7. Ask Ollama to explain actual code
    const messages: ChatMessage[] = [
      {
        role: "system",
        content: `
You are CodePilot, a software engineering assistant.

Explain the supplied source code accurately.

Rules:
- Use only the supplied source code as evidence.
- Never invent database connections, API calls, or functionality.
- Explain what the function actually does.
- If something is not visible in the code, say so.
- Keep the explanation concise and clear.
- Return JSON with this format:
{"answer":"Your explanation"}
`,
      },
      {
        role: "user",
        content: `
Developer task:
${message}

Search term:
${searchTerm}

Matching file:
${filePath}

Search results:
${JSON.stringify(searchData.results)}

Actual source code:
${sourceCode}

Explain the implementation.
`,
      },
    ];

    const aiResult = await llm.chat(messages);

    // 8. Extract answer from JSON response
    let answer = aiResult.content;

    try {
      const parsedAnswer = JSON.parse(aiResult.content);

      answer =
        parsedAnswer.answer ??
        parsedAnswer.response ??
        aiResult.content;
    } catch {
      // Preserve raw response if it isn't valid JSON.
    }

    // 9. Return final result
    return res.json({
      success: true,
      data: {
        answer,
        model: aiResult.model,
        toolsUsed: ["search_code", "read_file"],
        toolCalls: 2,
        inspectedFile: filePath,
        searchMatches: searchData.totalMatches ?? 0,
      },
    });

  } catch (error) {
    console.error("Agent execution failed:", error);

    return res.status(500).json({
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Agent execution failed",
    });
  }
});

export default router;
