import { Router } from "express";
import { z } from "zod";
import { executeTool } from "../tools/tool.registry";
import {
  getPendingProposal,
  deletePendingProposal,
} from "../tools/pending-proposal.store";

import {
  getRepairAttempts,
  setRepairAttempts,
  resetRepairAttempts,
} from "../tools/repair-attempts.store";

const router = Router();

const MAX_REPAIR_ATTEMPTS = 2;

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
          error instanceof Error ? error.message : errorMessage,
      });
    }
  });
};

// Existing tool routes
registerToolRoute(
  "/read-file",
  "read_file",
  "Failed to read file."
);

registerToolRoute(
  "/write-file",
  "write_file",
  "Failed to write file."
);

registerToolRoute(
  "/list-files",
  "list_files",
  "Failed to list files."
);

registerToolRoute(
  "/search-code",
  "search_code",
  "Failed to search code."
);

registerToolRoute(
  "/run-command",
  "run_command",
  "Failed to run command."
);

registerToolRoute(
  "/run-tests",
  "run_tests",
  "Failed to run tests."
);

registerToolRoute(
  "/analyze-test-failure",
  "analyze_test_failure",
  "Failed to analyze test failure."
);

registerToolRoute(
  "/propose-file-edit",
  "propose_file_edit",
  "Failed to propose file edit."
);

// Approve and apply a pending file-edit proposal.
router.post("/approve-file-edit", async (req, res) => {
  try {
    const schema = z.object({
      proposalId: z.string().uuid(),
    });

    const { proposalId } = schema.parse(req.body);

    // 1. Retrieve the pending proposal.
    const proposal = getPendingProposal(proposalId);

    if (!proposal) {
      return res.status(404).json({
        success: false,
        error: "Proposal not found or expired.",
      });
    }

    // 2. Consume the proposal so it cannot be approved twice.
    deletePendingProposal(proposalId);

    // 3. Apply the approved edit with original hash validation.
    const result = await executeTool("apply_file_edit", {
      path: proposal.path,
      content: proposal.proposedContent,
      expectedOriginalHash: proposal.originalHash,
    });

    // 4. Determine project path.
    const projectPath = proposal.path.split("/")[0];

    // 5. Automatically run tests after applying the edit.
    const tests = await executeTool("run_tests", {
      path: projectPath,
    });

    const testData = tests as {
      status?: string;
      passed?: boolean;
      exitCode?: number | null;
      timedOut?: boolean;
      stdout?: string;
      stderr?: string;
    };

    // 6. Diagnose failures and generate a repair proposal.
    let repair: unknown = null;

    if (testData.passed === true) {
      // Successful tests reset the repair counter.
      resetRepairAttempts(projectPath);
    } else if (
      testData.status === "failed" ||
      testData.status === "timeout"
    ) {
      const currentAttempts = getRepairAttempts(projectPath);

      if (currentAttempts >= MAX_REPAIR_ATTEMPTS) {
        repair = {
          status: "attempt_limit_reached",
          attempts: currentAttempts,
          maxAttempts: MAX_REPAIR_ATTEMPTS,
          message:
            "Maximum repair attempts reached. Manual intervention is required.",
        };
      } else {
        const attempt = currentAttempts + 1;

        try {
          // Ask AI to analyze actual test output.
          const diagnosis = await executeTool(
            "analyze_test_failure",
            {
              project: projectPath,
              command: "npm test",
              status: testData.status,
              exitCode: testData.exitCode ?? null,
              timedOut: testData.timedOut ?? false,
              stdout: testData.stdout ?? "",
              stderr: testData.stderr ?? "",
            }
          );

          const diagnosisData = diagnosis as {
            diagnosis?: {
              summary?: string;
              likelyCause?: string;
              evidence?: string[];
              suggestedFix?: string;
            };
          };

          const details = diagnosisData.diagnosis;

          if (!details?.suggestedFix) {
            throw new Error(
              "AI diagnosis did not provide a suggested fix."
            );
          }

          // Generate a proposal only. Never apply it automatically.
          const repairProposal = await executeTool(
            "propose_file_edit",
            {
              path: proposal.path,
              instruction: `
Repair the following test failure.

Summary:
${details.summary ?? "Tests failed."}

Likely cause:
${details.likelyCause ?? "Unknown"}

Evidence:
${(details.evidence ?? []).join("\n")}

Suggested fix:
${details.suggestedFix}

Fix the underlying problem while preserving existing functionality.
Do not modify unrelated code.
`,
            }
          );

          // Count the attempt only after successful proposal generation.
          setRepairAttempts(projectPath, attempt);

          repair = {
            status: "proposal_created",
            attempt,
            maxAttempts: MAX_REPAIR_ATTEMPTS,
            diagnosis,
            proposal: repairProposal,
            requiresUserApproval: true,
          };
        } catch (repairError) {
          repair = {
            status: "generation_failed",
            attempt,
            maxAttempts: MAX_REPAIR_ATTEMPTS,
            message:
              repairError instanceof Error
                ? repairError.message
                : "Automatic repair proposal generation failed.",
          };
        }
      }
    }

    // 7. Return complete workflow result.
    return res.status(200).json({
      success: true,
      data: {
        proposalId,
        result,
        tests,
        repair,
      },
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Failed to approve file edit.",
    });
  }
});

// Reject a pending proposal.
router.post("/reject-file-edit", async (req, res) => {
  try {
    const schema = z.object({
      proposalId: z.string().uuid(),
    });

    const { proposalId } = schema.parse(req.body);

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
        message: "Proposal rejected successfully.",
      },
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Failed to reject proposal.",
    });
  }
});

export default router;
