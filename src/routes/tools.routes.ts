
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

// Repository and testing routes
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
  "/analyze-test-failure",
  "analyze_test_failure",
  "Test failure analysis failed"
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

// Filesystem routes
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

// File editing routes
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

// Proposal action validation
const proposalActionSchema = z.object({
  proposalId: z.string().uuid(),
});

// Approve and apply a proposed edit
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

  // Consume the proposal before applying it.
  // This prevents duplicate and concurrent approvals.
  deletePendingProposal(proposalId);

  try {
    // 1. Apply the approved edit.
    const result = await executeTool("apply_file_edit", {
      path: proposal.path,
      content: proposal.proposedContent,
      expectedOriginalHash: proposal.originalHash,
    });

    // 2. Determine the project directory.
    // Example: demo-project/math.js -> demo-project
    const projectPath = proposal.path.split(/[\\/]/)[0];

    // 3. Automatically execute tests after successful application.
    let tests: unknown;

    try {
      tests = await executeTool("run_tests", {
        path: projectPath,
      });
    } catch (testError) {
      tests = {
        status: "error",
        passed: false,
        message:
          testError instanceof Error
            ? testError.message
            : "Test execution failed.",
      };
    }

    // 4. Return edit and test results.
    return res.status(200).json({
      success: true,
      data: {
        proposalId,
        result,
        tests,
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

// Reject a proposed edit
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
