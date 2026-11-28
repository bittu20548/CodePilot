import { Router } from "express";
import { z } from "zod";
import { executeTool } from "../tools/tool.registry";
import {
  getPendingChangePlan,
  deletePendingChangePlan,
} from "../tools/pending-change-plan.store";
import { applyMultipleFileEdits } from "../services/multi-file-edit.service";
import {
  getPendingProposal,
  deletePendingProposal,
} from "../tools/pending-proposal.store";

import { withRepairAttemptsLock } from "../tools/repair-attempts.lock";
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

    await withRepairAttemptsLock(projectPath, async () => {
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
    });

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


// Approve and apply a pending multi-file change plan.
router.post("/approve-change-plan", async (req, res) => {
  try {
    const schema = z.object({
      planId: z.string().uuid(),
    });

    const { planId } = schema.parse(req.body);
    const plan = getPendingChangePlan(planId);

    if (!plan) {
      return res.status(404).json({
        success: false,
        error: "Change plan not found or expired.",
      });
    }

    // Consume the plan before applying to prevent duplicate approval.
    deletePendingChangePlan(planId);

    // Defense in depth: every file must belong to the stored workspace.
    if (
      plan.files.some(
        (file) => !file.path.startsWith(`${plan.workspace}/`)
      )
    ) {
      return res.status(400).json({
        success: false,
        error: "Change plan contains a file outside its workspace.",
      });
    }

    let result;

    try {
      result = await applyMultipleFileEdits(
        plan.files.map((file) => ({
          path: file.path,
          content: file.proposedContent,
          expectedOriginalHash: file.originalHash,
        }))
      );
    } catch (error) {
      return res.status(409).json({
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to apply the approved change plan.",
        planConsumed: true,
        retry: "Generate a new change plan before trying again.",
      });
    }

    // Run project tests only after all planned edits have been applied.
    let tests;

    try {
      tests = await executeTool("run_tests", {
        path: plan.workspace,
      });
    } catch (error) {
      return res.status(500).json({
        success: false,
        data: {
          planId,
          result,
          tests: {
            status: "execution_error",
            passed: false,
            message:
              error instanceof Error
                ? error.message
                : "Test execution failed.",
          },
          changesRemainApplied: true,
        },
      });
    }

    const testData = tests as {
      status?: string;
      passed?: boolean;
    };

    if (testData.passed === true) {
      resetRepairAttempts(plan.workspace);
    }

    return res.status(200).json({
      success: true,
      data: {
        planId,
        result,
        tests,
        changesRemainApplied: true,
        automaticRepair: false,
        message:
          testData.passed === true
            ? "Change plan applied and tests passed."
            : "Change plan applied, but tests did not pass. The changes remain applied and require manual review or a new repair proposal.",
      },
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Failed to approve change plan.",
    });
  }
});

// Reject a pending multi-file change plan.
router.post("/reject-change-plan", async (req, res) => {
  try {
    const schema = z.object({
      planId: z.string().uuid(),
    });

    const { planId } = schema.parse(req.body);
    const plan = getPendingChangePlan(planId);

    if (!plan) {
      return res.status(404).json({
        success: false,
        error: "Change plan not found or expired.",
      });
    }

    deletePendingChangePlan(planId);

    return res.status(200).json({
      success: true,
      data: {
        planId,
        rejected: true,
        message: "Change plan rejected. No files were modified.",
      },
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Failed to reject change plan.",
    });
  }
});

export default router;
