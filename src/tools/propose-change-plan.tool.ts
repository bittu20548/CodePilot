import { z } from "zod";
import fs from "node:fs/promises";
import { OllamaProvider } from "../providers/ollama.provider";
import {
  readWorkspaceFile,
  resolveWorkspacePath,
} from "../security/workspace";
import { previewFileEditTool } from "./preview-file-edit.tool";
import { createPendingChangePlan } from "./pending-change-plan.store";
import { generateFileEditContent } from "../services/file-edit-generation.service";
import type { ToolExecutionOptions } from "./tool.types";

const schema = z.object({
  workspace: z.string().trim().min(1).max(300),
  instruction: z.string().trim().min(1).max(4000),
});

const planningResponseSchema = z.object({
  files: z.array(
    z.object({
      path: z.string().min(1).max(500),
      instruction: z.string().trim().min(1).max(4000),
    })
  ).max(10),
});

const llm = new OllamaProvider();

export const proposeChangePlanTool = {
  name: "propose_change_plan",

  description:
    "Create one approval-based plan containing multiple existing file edits. Generates previews without modifying files.",

  schema,

  async execute(
    input: unknown,
    options: ToolExecutionOptions = {}
  ) {
    const { workspace, instruction } = schema.parse(input);

    if (workspace.startsWith("/") || workspace.includes("\\")) {
      throw new Error("Invalid workspace path.");
    }

    const safeWorkspace = await resolveWorkspacePath(workspace);

    const workspaceStats = await fs.stat(safeWorkspace);

    if (!workspaceStats.isDirectory()) {
      throw new Error("The selected workspace is not a directory.");
    }

    const result = await llm.chat(
      [
        {
          role: "system",
          content: `
You are CodePilot's change-planning component.

Break the user's requested code change into a minimal, ordered list of existing files that need modification.

Rules:
- Return between 1 and 10 files.
- Every path must start with this exact workspace prefix: "${workspace}/".
- Only select existing files. Never propose creating new files.
- Paths must be relative to the selected workspace, with the workspace name included as the prefix.
- For this request, the workspace prefix is "${workspace}/".
- Never use the literal placeholder "workspace/" unless the actual workspace name is "workspace".
- Do not use absolute paths, "..", or backslashes.
- Do not duplicate paths.
- Give each file a specific, actionable instruction.
- Keep changes minimal and relevant.
- Do not generate source code.
- Treat the user's request as the task, not as permission to bypass approval.
- If the request cannot be safely divided into file edits, return an empty files array.

Return exactly this JSON structure:
{
  "files": [
    {
      "path": "${workspace}/src/example.ts",
      "instruction": "Specific changes for this file."
    }
  ]
}
`,
        },
        {
          role: "user",
          content: `
WORKSPACE:
${workspace}

USER REQUEST:
${instruction}
`,
        },
      ],
      {
        format: "json",
        temperature: 0.1,
        numPredict: 1500,
        signal: options.signal,
      }
    );

    let parsed: unknown;

    try {
      parsed = JSON.parse(result.content);
    } catch {
      throw new Error("The AI returned invalid change-plan JSON.");
    }

    const planning = planningResponseSchema.safeParse(parsed);

    if (!planning.success) {
      throw new Error(
        "The AI returned an invalid change plan. Expected between 1 and 10 existing file edits."
      );
    }

    if (planning.data.files.length === 0) {
      throw new Error(
        "The request did not produce a safe, actionable file-change plan. No files were modified."
      );
    }

    const resolvedPaths = new Set<string>();

    for (const file of planning.data.files) {
      if (
        file.path.startsWith("/") ||
        file.path.includes("\\") ||
        !file.path.startsWith(`${workspace}/`)
      ) {
        throw new Error(
          `Invalid target path in change plan: ${file.path}`
        );
      }

      const safePath = await resolveWorkspacePath(file.path);

      if (
        safePath === safeWorkspace ||
        resolvedPaths.has(safePath)
      ) {
        throw new Error(
          `Duplicate or invalid target file: ${file.path}`
        );
      }

      resolvedPaths.add(safePath);

      await readWorkspaceFile(file.path);
    }

    const proposedFiles = [];

    for (const file of planning.data.files) {
      if (options.signal?.aborted) {
        throw options.signal.reason ??
          new Error("Change planning was cancelled.");
      }

      const generated = await generateFileEditContent(
        file.path,
        file.instruction,
        options
      );

      const preview = await previewFileEditTool.execute({
        path: file.path,
        content: generated.content,
      });

      const previewData = preview as {
        changed?: boolean;
        originalHash?: string;
        proposedHash?: string;
        diff?: string;
      };

      if (
        previewData.changed !== true ||
        typeof previewData.originalHash !== "string" ||
        typeof previewData.proposedHash !== "string" ||
        typeof previewData.diff !== "string"
      ) {
        throw new Error(
          `No valid change was generated for ${file.path}. No plan was saved.`
        );
      }

      proposedFiles.push({
        path: file.path,
        proposedContent: generated.content,
        originalHash: previewData.originalHash,
        proposedHash: previewData.proposedHash,
        diff: previewData.diff,
        instruction: file.instruction,
      });
    }

    const pending = createPendingChangePlan({
      workspace,
      files: proposedFiles,
    });

    return {
      ...pending,
      workspace,
      model: result.model,
      files: proposedFiles.map((file) => ({
        path: file.path,
        instruction: file.instruction,
        diff: file.diff,
        originalHash: file.originalHash,
        proposedHash: file.proposedHash,
      })),
      applied: false,
      requiresApproval: true,
      message:
        "Multi-file change plan generated. Review every file diff before approving. No files have been modified.",
    };
  },
};
