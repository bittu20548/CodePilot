import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createSandboxWorkspace } from "./docker-sandbox.service";
import { executeInDockerSandbox } from "./docker-execution.service";
import { env } from "../config/env";

const workspaceRoot = path.resolve(process.cwd(), env.WORKSPACE_ROOT);

test("runs project tests inside Docker", async () => {
  const fixture = await fs.mkdtemp(
    path.join(workspaceRoot, "sandbox-docker-test-")
  );

  let snapshot: Awaited<ReturnType<typeof createSandboxWorkspace>> | undefined;

  try {
    await fs.writeFile(
      path.join(fixture, "package.json"),
      JSON.stringify({
        name: "docker-success-test",
        version: "1.0.0",
        scripts: { test: "node --test" },
      })
    );

    await fs.mkdir(path.join(fixture, "tests"));

    await fs.writeFile(
      path.join(fixture, "tests", "basic.test.js"),
      `const test = require("node:test");
const assert = require("node:assert/strict");
test("addition works", () => assert.equal(2 + 3, 5));`
    );

    snapshot = await createSandboxWorkspace(
      path.relative(workspaceRoot, fixture)
    );

    const result = await executeInDockerSandbox(snapshot.path);

    assert.equal(result.status, "passed");
    assert.equal(result.passed, true);
    assert.match(result.stdout, /tests 1/);
  } finally {
    if (snapshot) await snapshot.cleanup();

    await fs.rm(fixture, { recursive: true, force: true });
  }
});

test("reports failed test execution", async () => {
  const fixture = await fs.mkdtemp(
    path.join(workspaceRoot, "sandbox-docker-fail-")
  );

  let snapshot: Awaited<ReturnType<typeof createSandboxWorkspace>> | undefined;

  try {
    await fs.writeFile(
      path.join(fixture, "package.json"),
      JSON.stringify({
        name: "docker-failure-test",
        version: "1.0.0",
        scripts: { test: "node -e 'process.exit(1)'" },
      })
    );

    snapshot = await createSandboxWorkspace(
      path.relative(workspaceRoot, fixture)
    );

    const result = await executeInDockerSandbox(snapshot.path);

    assert.equal(result.status, "failed");
    assert.equal(result.passed, false);
    assert.equal(result.exitCode, 1);
  } finally {
    if (snapshot) await snapshot.cleanup();

    await fs.rm(fixture, { recursive: true, force: true });
  }
});

test("rejects a directory outside CodePilot sandbox snapshots", async () => {
  await assert.rejects(
    executeInDockerSandbox(workspaceRoot),
    /Only CodePilot sandbox snapshots may be mounted/
  );
});

test("times out and cleans up a running Docker test container", async () => {
  const fixture = await fs.mkdtemp(
    path.join(workspaceRoot, "sandbox-docker-timeout-")
  );

  let snapshot: Awaited<ReturnType<typeof createSandboxWorkspace>> | undefined;

  const containerName = `codepilot-test-${randomUUID()}`;

  try {
    await fs.writeFile(
      path.join(fixture, "package.json"),
      JSON.stringify({
        name: "docker-timeout-test",
        version: "1.0.0",
        scripts: {
          test: "node -e 'setInterval(() => {}, 1000)'",
        },
      })
    );

    snapshot = await createSandboxWorkspace(
      path.relative(workspaceRoot, fixture)
    );

    const result = await executeInDockerSandbox(
      snapshot.path,
      { timeoutMs: 1_000, stopTimeoutSeconds: 1 }
    );

    assert.equal(result.status, "timeout");
    assert.equal(result.timedOut, true);
  } finally {
    if (snapshot) await snapshot.cleanup();

    await fs.rm(fixture, { recursive: true, force: true });
  }
});

test("aborts and cleans up a running Docker test container", async () => {
  const fixture = await fs.mkdtemp(
    path.join(workspaceRoot, "sandbox-docker-abort-")
  );

  let snapshot: Awaited<ReturnType<typeof createSandboxWorkspace>> | undefined;
  const controller = new AbortController();
  const abortReason = new Error("Test cancellation requested");
  let containerName: string | undefined;

  try {
    await fs.writeFile(
      path.join(fixture, "package.json"),
      JSON.stringify({
        name: "docker-abort-test",
        version: "1.0.0",
        scripts: {
          test: "node -e 'setInterval(() => {}, 1000)'",
        },
      })
    );

    snapshot = await createSandboxWorkspace(
      path.relative(workspaceRoot, fixture)
    );

    const execution = executeInDockerSandbox(snapshot.path, {
      timeoutMs: 30_000,
      stopTimeoutSeconds: 1,
      signal: controller.signal,
      onContainerName: (name) => {
        containerName = name;
      },
    });

    setTimeout(() => controller.abort(abortReason), 1_000);

    await assert.rejects(execution, (error) => {
      assert.equal(error, abortReason);
      return true;
    });

    assert.ok(containerName, "Docker container name should be captured");

    const remainingContainers = execFileSync(
      "docker",
      ["ps", "-aq", "--filter", `name=^/${containerName}$`],
      { encoding: "utf8" }
    ).trim();

    assert.equal(
      remainingContainers,
      "",
      "Aborted Docker test must leave its container behind neither running nor stopped"
    );
  } finally {
    if (snapshot) await snapshot.cleanup();
    await fs.rm(fixture, { recursive: true, force: true });
  }
});

test("rejects invalid Docker execution timeout values", async () => {
  const invalidValues = [0, 999, 300001, -1000, 1.5, NaN, Infinity];

  for (const timeoutMs of invalidValues) {
    await assert.rejects(
      executeInDockerSandbox("/invalid/path", { timeoutMs }),
      /timeoutMs must be an integer/
    );
  }
});

test("rejects invalid Docker stop timeout values", async () => {
  const invalidValues = [0, -1, 11, 1.5, NaN, Infinity];

  for (const stopTimeoutSeconds of invalidValues) {
    await assert.rejects(
      executeInDockerSandbox("/invalid/path", {
        stopTimeoutSeconds,
      }),
      /stopTimeoutSeconds must be an integer/
    );
  }
});

test("accepts valid Docker execution option boundaries", async () => {
  const fixture = await fs.mkdtemp(
    path.join(workspaceRoot, "sandbox-docker-options-")
  );

  let snapshot: Awaited<ReturnType<typeof createSandboxWorkspace>> | undefined;

  try {
    await fs.writeFile(
      path.join(fixture, "package.json"),
      JSON.stringify({
        name: "docker-options-test",
        version: "1.0.0",
        scripts: { test: "node -e 'process.exit(0)'" },
      })
    );

    snapshot = await createSandboxWorkspace(
      path.relative(workspaceRoot, fixture)
    );

    const result = await executeInDockerSandbox(snapshot.path, {
  timeoutMs: 10_000,
  stopTimeoutSeconds: 1,
});

    assert.equal(result.status, "passed");
    assert.equal(result.passed, true);
  } finally {
    if (snapshot) await snapshot.cleanup();
    await fs.rm(fixture, { recursive: true, force: true });
  }
});
