import { Router } from "express";
import { z } from "zod";
import { executeTool } from "../tools/tool.registry";
import {
  getPendingProposal,
  deletePendingProposal,
} from "../tools/pending-proposal.store";

const router = Router();

const registerToolRoute = (
  route: string,
  toolName: string,
  errorMessage: string
) => {
  router.post(route, async (req, res) => {
    try {
      const result = await executeTool(toolName, req.body);

      return res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      return res.status(400).json({
        success: false,
        error:
          error instanceof Error
            ? error.message
            : errorMessage,
      });
    }
  });
};

registerToolRoute(
  "/analyze-project",
  "analyze_project",
  "Project analysis failed"
);
registerToolRoute(
  "/run-tests",
  "run_tests",
  "Test execution failed"
);

registerToolRoute(
  "/analyze-dependencies",
  "analyze_dependencies",
  "Dependency analysis failed"
);

registerToolRoute(
  "/analyze-entry-points",
  "analyze_entry_points",
  "Entry point analysis failed"
);

registerToolRoute(
  "/analyze-imports-exports",
  "analyze_imports_exports",
  "Import/export analysis failed"
);

registerToolRoute(
  "/analyze-repository",
  "analyze_repository",
  "Repository analysis failed"
);

registerToolRoute(
  "/list-files",
  "list_files",
  "File listing failed"
);

registerToolRoute(
  "/read-file",
  "read_file",
  "File reading failed"
);

registerToolRoute(
  "/search-code",
  "search_code",
  "Code search failed"
);

registerToolRoute(
  "/preview-file-edit",
  "preview_file_edit",
  "File edit preview failed"
);

registerToolRoute(
  "/apply-file-edit",
  "apply_file_edit",
  "File edit failed"
);
registerToolRoute(
  "/propose-file-edit",
  "propose_file_edit",
  "AI file edit proposal failed"
);

const proposalActionSchema = z.object({
  proposalId: z.string().uuid(),
});

router.post("/approve-file-edit", async (req, res) => {
  const validation = proposalActionSchema.safeParse(req.body);

  if (!validation.success) {
    return res.status(400).json({
      success: false,
      error: "A valid proposalId is required.",
    });
  }

  const { proposalId } = validation.data;
  const proposal = getPendingProposal(proposalId);

  if (!proposal) {
    return res.status(404).json({
      success: false,
      error: "Proposal not found or expired. Generate a new proposal.",
    });
  }

  // Consume the proposal before applying it so the same ID
  // cannot be approved twice, including concurrent requests.
  deletePendingProposal(proposalId);

  try {
    const result = await executeTool("apply_file_edit", {
      path: proposal.path,
      content: proposal.proposedContent,
      expectedOriginalHash: proposal.originalHash,
    });

    return res.status(200).json({
      success: true,
      data: {
        proposalId,
        result,
      },
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "File approval failed.";

    const stale = message.includes("File has changed");

    return res.status(stale ? 409 : 400).json({
      success: false,
      error: message,
      proposalInvalidated: true,
    });
  }
});

router.post("/reject-file-edit", (req, res) => {
  const validation = proposalActionSchema.safeParse(req.body);

  if (!validation.success) {
    return res.status(400).json({
      success: false,
      error: "A valid proposalId is required.",
    });
  }

  const { proposalId } = validation.data;
  const proposal = getPendingProposal(proposalId);

  if (!proposal) {
    return res.status(404).json({
      success: false,
      error: "Proposal not found or expired.",
    });
  }

  deletePendingProposal(proposalId);

  return res.status(200).json({
    success: true,
    data: {
      proposalId,
      rejected: true,
      message: "Proposal rejected. The original file was not modified.",
    },
  });
});

export default router;
