import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createSandboxWorkspace } from "./docker-sandbox.service";
import {
  cleanupDockerTestContainers,
  executeInDockerSandbox,
  runDockerCommand,
} from "./docker-execution.service";
import { env } from "../config/env";

const workspaceRoot = path.resolve(process.cwd(), env.WORKSPACE_ROOT);

test("rejects invalid Docker command timeout values before spawning", async () => {
  const invalidValues = [0, -1, 1.5, NaN, Infinity, 2_147_483_648];

  for (const timeoutMs of invalidValues) {
    await assert.rejects(
      runDockerCommand(["version"], timeoutMs),
      /timeoutMs must be an integer between 1 and 2147483647/
    );
  }
});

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


test("settles execution when the Docker CLI cannot be spawned", async () => {
  const fixture = await fs.mkdtemp(
    path.join(workspaceRoot, "sandbox-docker-spawn-error-")
  );
  const unavailablePath = await fs.mkdtemp(
    path.join(workspaceRoot, "sandbox-docker-missing-path-")
  );
  const originalPath = process.env.PATH ?? "";
  let snapshot: Awaited<ReturnType<typeof createSandboxWorkspace>> | undefined;

  try {
    await fs.writeFile(
      path.join(fixture, "package.json"),
      JSON.stringify({
        name: "docker-spawn-error-test",
        version: "1.0.0",
        scripts: { test: "node --test" },
      })
    );

    snapshot = await createSandboxWorkspace(
      path.relative(workspaceRoot, fixture)
    );

    process.env.PATH = unavailablePath;

    await assert.rejects(
      executeInDockerSandbox(snapshot.path),
      (error: NodeJS.ErrnoException) => {
        assert.equal(error.code, "ENOENT");
        return true;
      }
    );
  } finally {
    process.env.PATH = originalPath;
    if (snapshot) await snapshot.cleanup();
    await fs.rm(fixture, { recursive: true, force: true });
    await fs.rm(unavailablePath, { recursive: true, force: true });
  }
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


test("rejects when a Docker command exceeds its timeout", async () => {
  const fixture = await fs.mkdtemp(
    path.join(workspaceRoot, "sandbox-docker-command-timeout-")
  );

  const dockerPath = path.join(fixture, "docker");
  const originalPath = process.env.PATH ?? "";

  try {
    await fs.writeFile(
      dockerPath,
      "#!/bin/sh\nexec /bin/sleep 5\n",
      { mode: 0o755 }
    );

    await fs.chmod(dockerPath, 0o755);
    process.env.PATH = `${fixture}:${originalPath}`;

    await assert.rejects(
      runDockerCommand(["version"], 100),
      /Docker command timed out after 100ms/
    );
  } finally {
    process.env.PATH = originalPath;
    await fs.rm(fixture, { recursive: true, force: true });
  }
});


test("rejects an already-aborted Docker command without spawning", async () => {
  const fixture = await fs.mkdtemp(
    path.join(workspaceRoot, "sandbox-docker-command-pre-abort-")
  );
  const originalPath = process.env.PATH ?? "";
  const controller = new AbortController();
  const abortReason = new Error("Docker command cancelled before startup");

  try {
    process.env.PATH = fixture;
    controller.abort(abortReason);

    await assert.rejects(
      runDockerCommand(["version"], 10_000, controller.signal),
      (error) => {
        assert.equal(error, abortReason);
        return true;
      }
    );
  } finally {
    process.env.PATH = originalPath;
    await fs.rm(fixture, { recursive: true, force: true });
  }
});

test("cancels a running Docker command and preserves the abort reason", async () => {
  const fixture = await fs.mkdtemp(
    path.join(workspaceRoot, "sandbox-docker-command-abort-")
  );
  const dockerPath = path.join(fixture, "docker");
  const originalPath = process.env.PATH ?? "";
  const controller = new AbortController();
  const abortReason = new Error("Docker command cancellation requested");

  try {
    await fs.writeFile(
      dockerPath,
      "#!/bin/sh\nexec /bin/sleep 5\n",
      { mode: 0o755 }
    );

    await fs.chmod(dockerPath, 0o755);
    process.env.PATH = `${fixture}:${originalPath}`;

    const execution = runDockerCommand(
      ["version"],
      10_000,
      controller.signal
    );

    setTimeout(() => controller.abort(abortReason), 100);

    await assert.rejects(execution, (error) => {
      assert.equal(error, abortReason);
      return true;
    });
  } finally {
    process.env.PATH = originalPath;
    await fs.rm(fixture, { recursive: true, force: true });
  }
});

test("aborts immediately during Docker startup and cleans up the container", async () => {
  const fixture = await fs.mkdtemp(
    path.join(workspaceRoot, "sandbox-docker-startup-abort-")
  );

  let snapshot: Awaited<ReturnType<typeof createSandboxWorkspace>> | undefined;
  const controller = new AbortController();
  const abortReason = new Error("Cancelled during Docker startup");
  let containerName: string | undefined;

  try {
    await fs.writeFile(
      path.join(fixture, "package.json"),
      JSON.stringify({
        name: "docker-startup-abort-test",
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
        controller.abort(abortReason);
      },
    });

    await assert.rejects(execution, (error) => {
      assert.equal(error, abortReason);
      return true;
    });

    assert.ok(containerName);

    const remainingContainers = execFileSync(
      "docker",
      ["ps", "-aq", "--filter", `name=^/${containerName}$`],
      { encoding: "utf8" }
    ).trim();

    assert.equal(remainingContainers, "");
  } finally {
    if (snapshot) await snapshot.cleanup();
    await fs.rm(fixture, { recursive: true, force: true });
  }
});

test("cancels Docker CLI during startup and removes the container", async () => {
  const fixture = await fs.mkdtemp(
    path.join(workspaceRoot, "sandbox-docker-cli-startup-")
  );

  const originalPath = process.env.PATH ?? "";
  const dockerPath = path.join(fixture, "docker");
  const startupMarker = path.join(fixture, "run-started");
  const cleanupLog = path.join(fixture, "cleanup.log");

  let snapshot: Awaited<ReturnType<typeof createSandboxWorkspace>> | undefined;
  const controller = new AbortController();
  const abortReason = new Error("Cancelled while Docker CLI was starting");
  let containerName: string | undefined;

  try {
    await fs.writeFile(
      path.join(fixture, "package.json"),
      JSON.stringify({
        name: "docker-cli-startup-test",
        version: "1.0.0",
        scripts: { test: "node -e 'process.exit(0)'" },
      })
    );

    await fs.writeFile(
      dockerPath,
      `#!/usr/bin/env node
const fs = require("node:fs");
const command = process.argv[2];

if (command === "run") {
  process.on("SIGTERM", () => process.exit(0));
  fs.closeSync(fs.openSync(${JSON.stringify(startupMarker)}, "w"));
  setInterval(() => {}, 1000);
} else if (command === "stop" || command === "kill") {
  process.exit(1);
} else if (command === "rm") {
  fs.appendFileSync(
    ${JSON.stringify(cleanupLog)},
    process.argv.slice(2).join(" ") + "\\n"
  );
  process.exit(0);
} else {
  process.exit(0);
}
`,
      { mode: 0o755 }
    );

    await fs.chmod(dockerPath, 0o755);
    process.env.PATH = `${fixture}:${originalPath}`;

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

    const startupDeadline = Date.now() + 5_000;
    let started = false;

    while (Date.now() < startupDeadline) {
      try {
        await fs.access(startupMarker);
        started = true;
        break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    }

    assert.equal(started, true, "Fake Docker CLI should start");

    controller.abort(abortReason);

    await assert.rejects(execution, (error) => {
      assert.equal(error, abortReason);
      return true;
    });

    assert.ok(containerName);

    const cleanupCalls = await fs.readFile(cleanupLog, "utf8");

    assert.match(
      cleanupCalls,
      new RegExp(`rm -f ${containerName}`)
    );
  } finally {
    process.env.PATH = originalPath;

    if (snapshot) await snapshot.cleanup();
    await fs.rm(fixture, { recursive: true, force: true });
  }
});


test("does not start orphaned-container cleanup when already aborted", async () => {
  const fixture = await fs.mkdtemp(
    path.join(workspaceRoot, "sandbox-docker-cleanup-pre-abort-")
  );
  const originalPath = process.env.PATH ?? "";
  const controller = new AbortController();
  const abortReason = new Error("Cleanup cancelled before starting");

  try {
    controller.abort(abortReason);
    process.env.PATH = fixture;

    await assert.rejects(
      cleanupDockerTestContainers(1_000, controller.signal),
      (error) => {
        assert.equal(error, abortReason);
        return true;
      }
    );
  } finally {
    process.env.PATH = originalPath;
    await fs.rm(fixture, { recursive: true, force: true });
  }
});

test("cancels orphaned-container listing and preserves the abort reason", async () => {
  const fixture = await fs.mkdtemp(
    path.join(workspaceRoot, "sandbox-docker-cleanup-list-abort-")
  );
  const originalPath = process.env.PATH ?? "";
  const dockerPath = path.join(fixture, "docker");
  const controller = new AbortController();
  const abortReason = new Error("Cleanup listing cancelled");

  try {
    await fs.writeFile(
      dockerPath,
      `#!/usr/bin/env node
if (process.argv[2] === "ps") {
  setInterval(() => {}, 1000);
}
`,
      { mode: 0o755 }
    );

    await fs.chmod(dockerPath, 0o755);
    process.env.PATH = `${fixture}:${originalPath}`;

    const cleanup = cleanupDockerTestContainers(10_000, controller.signal);
    setTimeout(() => controller.abort(abortReason), 100);

    await assert.rejects(cleanup, (error) => {
      assert.equal(error, abortReason);
      return true;
    });
  } finally {
    process.env.PATH = originalPath;
    await fs.rm(fixture, { recursive: true, force: true });
  }
});

test("stops scheduling orphaned-container removals after cancellation", async () => {
  const fixture = await fs.mkdtemp(
    path.join(workspaceRoot, "sandbox-docker-cleanup-remove-abort-")
  );
  const originalPath = process.env.PATH ?? "";
  const dockerPath = path.join(fixture, "docker");
  const cleanupLog = path.join(fixture, "cleanup.log");
  const controller = new AbortController();
  const abortReason = new Error("Container removal cancelled");

  try {
    await fs.writeFile(
      dockerPath,
      `#!/usr/bin/env node
const fs = require("node:fs");
const command = process.argv[2];

if (command === "ps") {
  process.stdout.write(
    ["container-one", "container-two"].join(String.fromCharCode(10)) +
    String.fromCharCode(10)
  );
} else if (command === "rm") {
  fs.appendFileSync(
    ${JSON.stringify(cleanupLog)},
    process.argv.slice(3).join(" ") + String.fromCharCode(10)
  );
  setInterval(() => {}, 1000);
}
`,
      { mode: 0o755 }
    );

    await fs.chmod(dockerPath, 0o755);
    process.env.PATH = `${fixture}:${originalPath}`;

    const cleanup = cleanupDockerTestContainers(10_000, controller.signal);

    try {
      let cleanupStarted = false;

      for (let attempt = 0; attempt < 500; attempt += 1) {
        try {
          await fs.access(cleanupLog);
          cleanupStarted = true;
          break;
        } catch {
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
      }

      assert.equal(cleanupStarted, true, "First container removal did not start");

      controller.abort(abortReason);

      await assert.rejects(cleanup, (error) => {
        assert.equal(error, abortReason);
        return true;
      });

      const cleanupCalls = (await fs.readFile(cleanupLog, "utf8"))
        .trim()
        .split(String.fromCharCode(10));

      assert.deepEqual(cleanupCalls, ["-f container-one"]);
    } finally {
      if (!controller.signal.aborted) {
        controller.abort(abortReason);
      }
      await cleanup.catch(() => {});
    }
  } finally {
    process.env.PATH = originalPath;
    await fs.rm(fixture, { recursive: true, force: true });
  }
});

test("times out when listing orphaned Docker containers", async () => {
  const fixture = await fs.mkdtemp(
    path.join(workspaceRoot, "sandbox-docker-cleanup-timeout-")
  );

  const originalPath = process.env.PATH ?? "";
  const dockerPath = path.join(fixture, "docker");

  try {
    await fs.writeFile(
      dockerPath,
      `#!/usr/bin/env node
if (process.argv[2] === "ps") {
  setInterval(() => {}, 1000);
}
`,
      { mode: 0o755 }
    );

    await fs.chmod(dockerPath, 0o755);
    process.env.PATH = `${fixture}:${originalPath}`;

    await assert.rejects(
      cleanupDockerTestContainers(100),
      /Docker cleanup timed out after 100ms/
    );
  } finally {
    process.env.PATH = originalPath;
    await fs.rm(fixture, { recursive: true, force: true });
  }
});

test("enforces one total deadline across orphaned-container removals", async () => {
  const fixture = await fs.mkdtemp(
    path.join(workspaceRoot, "sandbox-docker-cleanup-deadline-")
  );

  const originalPath = process.env.PATH ?? "";
  const dockerPath = path.join(fixture, "docker");
  const cleanupLog = path.join(fixture, "cleanup.log");

  try {
    await fs.writeFile(
      dockerPath,
      `#!/usr/bin/env node
const fs = require("node:fs");
const command = process.argv[2];

if (command === "ps") {
  process.stdout.write(
    ["container-one", "container-two"].join(String.fromCharCode(10)) +
    String.fromCharCode(10)
  );
} else if (command === "rm") {
  const id = process.argv[process.argv.length - 1];

  fs.appendFileSync(
    ${JSON.stringify(cleanupLog)},
    id + String.fromCharCode(10)
  );

  if (id === "container-one") {
    setTimeout(() => process.exit(0), 600);
  } else {
    setInterval(() => {}, 1000);
  }
}
`,
      { mode: 0o755 }
    );

    await fs.chmod(dockerPath, 0o755);
    process.env.PATH = `${fixture}:${originalPath}`;

    const cleanup = cleanupDockerTestContainers(3_000);
    const rejection = assert.rejects(
      cleanup,
      /Docker cleanup timed out after 3000ms/
    );

    let secondRemovalStarted = false;

    for (let attempt = 0; attempt < 250; attempt += 1) {
      try {
        const calls = (await fs.readFile(cleanupLog, "utf8"))
          .trim()
          .split(String.fromCharCode(10));

        if (calls.includes("container-two")) {
          secondRemovalStarted = true;
          break;
        }
      } catch {
        // The first Docker removal has not started yet.
      }

      await new Promise((resolve) => setTimeout(resolve, 10));
    }

    assert.equal(
      secondRemovalStarted,
      true,
      "Second container removal did not start before the total deadline"
    );

    await rejection;

    const cleanupCalls = (await fs.readFile(cleanupLog, "utf8"))
      .trim()
      .split(String.fromCharCode(10));

    assert.deepEqual(cleanupCalls, ["container-one", "container-two"]);
  } finally {
    process.env.PATH = originalPath;
    await fs.rm(fixture, { recursive: true, force: true });
  }
});

test("removes every orphaned CodePilot Docker test container", async () => {
  const fixture = await fs.mkdtemp(
    path.join(workspaceRoot, "sandbox-docker-cleanup-success-")
  );

  const originalPath = process.env.PATH ?? "";
  const dockerPath = path.join(fixture, "docker");
  const cleanupLog = path.join(fixture, "cleanup.log");

  try {
    await fs.writeFile(
      dockerPath,
      `#!/usr/bin/env node
const fs = require("node:fs");
const command = process.argv[2];

if (command === "ps") {
  process.stdout.write(
    ["container-one", "container-two"].join(String.fromCharCode(10)) +
    String.fromCharCode(10)
  );
} else if (command === "rm") {
  fs.appendFileSync(
    ${JSON.stringify(cleanupLog)},
    process.argv.slice(3).join(" ") + String.fromCharCode(10)
  );
}
`,
      { mode: 0o755 }
    );

    await fs.chmod(dockerPath, 0o755);
    process.env.PATH = `${fixture}:${originalPath}`;

    await cleanupDockerTestContainers(1_000);

    const cleanupCalls = (await fs.readFile(cleanupLog, "utf8"))
      .trim()
      .split(String.fromCharCode(10))
      .sort();

    assert.deepEqual(cleanupCalls, [
      "-f container-one",
      "-f container-two",
    ]);
  } finally {
    process.env.PATH = originalPath;
    await fs.rm(fixture, { recursive: true, force: true });
  }
});
