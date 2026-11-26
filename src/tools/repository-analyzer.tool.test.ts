import test from "node:test";
import assert from "node:assert/strict";
import { repositoryAnalyzerTool } from "./repository-analyzer.tool";

test("general repository analysis does not assume a target file", async () => {
  const result = await repositoryAnalyzerTool.execute({
    path: "demo-project",
  }) as {
    status: string;
    analysis: {
      impactAnalysis: unknown;
      symbolImpactAnalysis: unknown;
    };
  };

  assert.equal(result.status, "completed");
  assert.equal(result.analysis.impactAnalysis, null);
  assert.equal(result.analysis.symbolImpactAnalysis, null);
});

test("explicit target file enables file impact analysis", async () => {
  const result = await repositoryAnalyzerTool.execute({
    path: "demo-project",
    targetFile: "user.js",
  }) as {
    status: string;
    analysis: {
      impactAnalysis: {
        targetFile: string;
        exists: boolean;
      } | null;
    };
  };

  assert.equal(result.status, "completed");
  assert.ok(result.analysis.impactAnalysis);
  assert.equal(result.analysis.impactAnalysis.targetFile, "user.js");
  assert.equal(result.analysis.impactAnalysis.exists, true);
});

test("rejects target symbol when target file is missing", async () => {
  await assert.rejects(
    repositoryAnalyzerTool.execute({
      path: "demo-project",
      targetSymbol: "getAllUsers",
    }),
    /targetFile is required when targetSymbol is provided/
  );
});
