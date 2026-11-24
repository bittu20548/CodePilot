import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { runTestsTool } from "./run-tests.tool";
import { env } from "../config/env";

test("force-kills a test process that ignores SIGTERM", async () => {
  const workspaceRoot = path.resolve(process.cwd(), env.WORKSPACE_ROOT);
  const fixture = await fs.mkdtemp(
    path.join(workspaceRoot, "run-tests-timeout-")
  );

  try {
    await fs.writeFile(
      path.join(fixture, "package.json"),
      JSON.stringify({
        name: "timeout-test-fixture",
        version: "1.0.0",
        scripts: {
          test: `node -e 'process.on("SIGTERM", () => {}); setInterval(() => {}, 1000)'`,
        },
      })
    );

    const projectPath = path.relative(workspaceRoot, fixture);
    const startedAt = Date.now();

    const result = await runTestsTool.execute(
      { path: projectPath },
      {
        timeoutMs: 250,
        forceKillDelayMs: 500,
      }
    ) as { status: string; timedOut: boolean };

    const elapsedMs = Date.now() - startedAt;

    assert.equal(result.status, "timeout");
    assert.equal(result.timedOut, true);
    assert.ok(
      elapsedMs >= 650,
      `Expected forced termination after the grace period; elapsed ${elapsedMs}ms`
    );
  } finally {
    await fs.rm(fixture, { recursive: true, force: true });
  }
});
