import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { runTestsTool } from "./run-tests.tool";
import { env } from "../config/env";

async function createFixture(script: string): Promise<{
  fixture: string;
  projectPath: string;
}> {
  const workspaceRoot = path.resolve(process.cwd(), env.WORKSPACE_ROOT);
  const fixture = await fs.mkdtemp(
    path.join(workspaceRoot, "run-tests-fixture-")
  );

  await fs.writeFile(
    path.join(fixture, "package.json"),
    JSON.stringify({
      name: "run-tests-fixture",
      version: "1.0.0",
      scripts: { test: script },
    })
  );

  return {
    fixture,
    projectPath: path.relative(workspaceRoot, fixture),
  };
}

test("runs tests inside Docker and passes", async () => {
  const { fixture, projectPath } = await createFixture(
    "node -e 'console.log(\"Docker test passed\")'"
  );

  try {
    const result = await runTestsTool.execute({
      path: projectPath,
    }) as { status: string; passed: boolean; stdout: string };

    assert.equal(result.status, "passed");
    assert.equal(result.passed, true);
    assert.match(result.stdout, /Docker test passed/);
  } finally {
    await fs.rm(fixture, { recursive: true, force: true });
  }
});

test("reports failed tests from Docker", async () => {
  const { fixture, projectPath } = await createFixture(
    "node -e 'process.exit(1)'"
  );

  try {
    const result = await runTestsTool.execute({
      path: projectPath,
    }) as { status: string; passed: boolean; exitCode: number | null };

    assert.equal(result.status, "failed");
    assert.equal(result.passed, false);
    assert.equal(result.exitCode, 1);
  } finally {
    await fs.rm(fixture, { recursive: true, force: true });
  }
});

test("stops a timed-out Docker test container", async () => {
  const { fixture, projectPath } = await createFixture(
    "node -e 'setInterval(() => {}, 1000)'"
  );

  try {
    const startedAt = Date.now();

    const result = await runTestsTool.execute(
      { path: projectPath },
      { timeoutMs: 1_000, stopTimeoutSeconds: 1 }
    ) as { status: string; timedOut: boolean };

    const elapsedMs = Date.now() - startedAt;

    assert.equal(result.status, "timeout");
    assert.equal(result.timedOut, true);
    assert.ok(elapsedMs < 15_000, `Timeout cleanup took ${elapsedMs}ms`);
  } finally {
    await fs.rm(fixture, { recursive: true, force: true });
  }
});

test("rejects projects declaring npm dependencies", async () => {
  const { fixture, projectPath } = await createFixture(
    "node --test"
  );

  try {
    const packagePath = path.join(fixture, "package.json");
    const packageJson = JSON.parse(
      await fs.readFile(packagePath, "utf-8")
    );

    packageJson.dependencies = { express: "^5.0.0" };

    await fs.writeFile(packagePath, JSON.stringify(packageJson));

    const result = await runTestsTool.execute({
      path: projectPath,
    }) as { status: string; passed: boolean };

    assert.equal(result.status, "dependencies_not_supported");
    assert.equal(result.passed, false);
  } finally {
    await fs.rm(fixture, { recursive: true, force: true });
  }
});
