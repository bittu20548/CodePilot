import { z } from "zod";
import { previewFileEditTool } from "./preview-file-edit.tool";
import { createPendingProposal } from "./pending-proposal.store";
import { generateFileEditContent } from "../services/file-edit-generation.service";
import type { ToolExecutionOptions } from "./tool.types";

const proposeFileEditSchema = z.object({
  path: z.string().min(1).max(500),
  instruction: z.string().trim().min(1).max(4000),
});

export const proposeFileEditTool = {
  name: "propose_file_edit",

  description:
    "Generate a proposed code change for an existing workspace file and preview the diff without modifying the file.",

  schema: proposeFileEditSchema,

  async execute(input: unknown, options: ToolExecutionOptions = {}) {
    const { path, instruction } =
      proposeFileEditSchema.parse(input);

    const generated = await generateFileEditContent(
      path,
      instruction,
      options
    );

    const proposedContent = generated.content;

    const preview = await previewFileEditTool.execute({
      path,
      content: proposedContent,
    });

    const previewData = preview as {
      changed?: boolean;
      originalHash?: string;
    };

    if (
      previewData.changed !== true ||
      typeof previewData.originalHash !== "string"
    ) {
      throw new Error(
        "No valid file change was generated. No pending proposal was created."
      );
    }

    const pending = createPendingProposal({
      path,
      proposedContent,
      originalHash: previewData.originalHash,
    });

    return {
      proposalId: pending.proposalId,
      expiresAt: pending.expiresAt,
      path,
      instruction,
      model: generated.model,
      proposedContent,
      preview,
      applied: false,
      message:
        "AI proposal generated and preservation checks passed. Review the preview before approving any file modification.",
    };
  },
};
