import { spawn } from "node:child_process";
import path from "node:path";
import fs from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { logger } from "../lib/logger";
import { env } from "../config/env";

const DEFAULT_TIMEOUT_MS = 60_000;
const MIN_TIMEOUT_MS = 1_000;
const MAX_TIMEOUT_MS = 300_000;

const DEFAULT_STOP_TIMEOUT_SECONDS = 2;
const MIN_STOP_TIMEOUT_SECONDS = 1;
const MAX_STOP_TIMEOUT_SECONDS = 10;

const MAX_OUTPUT_SIZE = 100_000;
const IMAGE = "node:22-alpine";

export interface DockerExecutionOptions {
  timeoutMs?: number;
  stopTimeoutSeconds?: number;
  signal?: AbortSignal;
  onContainerName?: (name: string) => void;
}

export interface DockerExecutionResult {
  status: "passed" | "failed" | "timeout";
  passed: boolean;
  exitCode: number | null;
  timedOut: boolean;
  outputTruncated: boolean;
  stdout: string;
  stderr: string;
}

function validateOptions(options: DockerExecutionOptions): {
  timeoutMs: number;
  stopTimeoutSeconds: number;
} {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const stopTimeoutSeconds =
    options.stopTimeoutSeconds ?? DEFAULT_STOP_TIMEOUT_SECONDS;

  if (
    !Number.isInteger(timeoutMs) ||
    timeoutMs < MIN_TIMEOUT_MS ||
    timeoutMs > MAX_TIMEOUT_MS
  ) {
    throw new Error(
      `timeoutMs must be an integer between ${MIN_TIMEOUT_MS} and ${MAX_TIMEOUT_MS}`
    );
  }

  if (
    !Number.isInteger(stopTimeoutSeconds) ||
    stopTimeoutSeconds < MIN_STOP_TIMEOUT_SECONDS ||
    stopTimeoutSeconds > MAX_STOP_TIMEOUT_SECONDS
  ) {
    throw new Error(
      `stopTimeoutSeconds must be an integer between ${MIN_STOP_TIMEOUT_SECONDS} and ${MAX_STOP_TIMEOUT_SECONDS}`
    );
  }

  return {
    timeoutMs,
    stopTimeoutSeconds,
  };
}

async function runDockerCommandWithOutput(
  args: string[],
  timeoutMs = 10_000,
  signal?: AbortSignal
): Promise<{ exitCode: number | null; stdout: string }> {
  const maxTimerDelayMs = 2_147_483_647;

  if (
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > maxTimerDelayMs
  ) {
    throw new Error(
      `timeoutMs must be an integer between 1 and ${maxTimerDelayMs}`
    );
  }

  if (signal?.aborted) {
    throw signal.reason ?? new Error("Docker command aborted");
  }

  return new Promise((resolve, reject) => {
    const child = spawn("docker", args, {
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
      env: {
        PATH: process.env.PATH ?? "",
        HOME: process.env.HOME ?? "",
        TMPDIR: process.env.TMPDIR ?? "/tmp",
      },
    });

    let settled = false;
    let failure: unknown;
    let hasFailure = false;
    let stdout = "";
    let forceKillTimer: ReturnType<typeof setTimeout> | undefined;

    const cleanup = () => {
      clearTimeout(timer);
      if (forceKillTimer) clearTimeout(forceKillTimer);
      signal?.removeEventListener("abort", abortHandler);
    };

    const abortHandler = () => {
      if (settled || hasFailure) return;

      hasFailure = true;
      failure = signal?.reason ?? new Error("Docker command aborted");

      child.kill("SIGTERM");

      forceKillTimer = setTimeout(() => {
        if (!settled) child.kill("SIGKILL");
      }, 2_000);
    };

    const timer = setTimeout(() => {
      if (settled || hasFailure) return;

      hasFailure = true;
      failure = new Error(`Docker command timed out after ${timeoutMs}ms`);
      child.kill("SIGKILL");
    }, timeoutMs);

    child.stdout.on("data", (chunk: Buffer) => {
      if (hasFailure) return;

      stdout += chunk.toString("utf8");

      if (Buffer.byteLength(stdout, "utf8") > MAX_OUTPUT_SIZE) {
        hasFailure = true;
        failure = new Error("Docker command output exceeded the allowed limit");
        child.kill("SIGKILL");
      }
    });

    signal?.addEventListener("abort", abortHandler, { once: true });

    if (signal?.aborted) {
      abortHandler();
    }

    child.once("error", (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(hasFailure ? failure : error);
    });

    child.once("close", (exitCode) => {
      if (settled) return;
      settled = true;
      cleanup();

      if (hasFailure) {
        reject(failure);
        return;
      }

      resolve({ exitCode, stdout });
    });
  });
}

export async function runDockerCommand(
  args: string[],
  timeoutMs = 10_000,
  signal?: AbortSignal
): Promise<{ exitCode: number | null }> {
  const result = await runDockerCommandWithOutput(args, timeoutMs, signal);
  return { exitCode: result.exitCode };
}
async function removeContainer(name: string): Promise<void> {
  try {
    await runDockerCommand(["rm", "-f", name]);
  } catch {
    // Best-effort cleanup. Preserve the original execution result.
  }
}

export async function cleanupDockerTestContainers(
  timeoutMs = 10_000,
  signal?: AbortSignal
): Promise<void> {
  if (
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 2_147_483_647
  ) {
    throw new Error("Docker cleanup timeout must be a positive integer");
  }

  if (signal?.aborted) {
    throw signal.reason ?? new Error("Docker cleanup aborted");
  }

  const cleanupController = new AbortController();
  const abortFromCaller = () => {
    cleanupController.abort(
      signal?.reason ?? new Error("Docker cleanup aborted")
    );
  };

  signal?.addEventListener("abort", abortFromCaller, { once: true });

  const deadlineTimer = setTimeout(() => {
    cleanupController.abort(
      new Error(`Docker cleanup timed out after ${timeoutMs}ms`)
    );
  }, timeoutMs);

  const cleanupSignal = cleanupController.signal;

  try {
    const result = await runDockerCommandWithOutput(
      ["ps", "-aq", "--filter", "name=^/codepilot-test-"],
      timeoutMs,
      cleanupSignal
    );

    if (cleanupSignal.aborted) {
      throw cleanupSignal.reason ?? new Error("Docker cleanup aborted");
    }

    if (result.exitCode !== 0) {
      throw new Error("Could not list CodePilot Docker containers");
    }

    const containerIds = result.stdout
      .split("\n")
      .map((id) => id.trim())
      .filter(Boolean);

    let removedCount = 0;

    for (const id of containerIds) {
      if (cleanupSignal.aborted) {
        throw cleanupSignal.reason ?? new Error("Docker cleanup aborted");
      }

      await runDockerCommand(["rm", "-f", id], timeoutMs, cleanupSignal);

      if (cleanupSignal.aborted) {
        throw cleanupSignal.reason ?? new Error("Docker cleanup aborted");
      }

      removedCount += 1;
    }

    if (removedCount > 0) {
      logger.info(
        {
          event: "orphaned_docker_containers_cleaned",
          count: removedCount,
        },
        "Orphaned Docker test containers cleaned up"
      );
    }
  } finally {
    clearTimeout(deadlineTimer);
    signal?.removeEventListener("abort", abortFromCaller);
  }
}
async function stopContainer(
  name: string,
  timeoutSeconds: number
): Promise<void> {
  try {
    const result = await runDockerCommand(
      ["stop", "--time", String(timeoutSeconds), name],
      (timeoutSeconds + 5) * 1000
    );

    if (result.exitCode === 0) return;
  } catch {
    // Fall through to forceful cleanup.
  }

  try {
    await runDockerCommand(["kill", name]);
  } catch {
    // Final cleanup will attempt docker rm -f.
  }
}

async function validateSnapshot(
  snapshotPath: string
): Promise<string> {
  if (!path.isAbsolute(snapshotPath)) {
    throw new Error("Sandbox snapshot path must be absolute");
  }

  const workspaceRoot = await fs.realpath(
    path.resolve(process.cwd(), env.WORKSPACE_ROOT)
  );

  const snapshot = await fs.lstat(snapshotPath);

  if (snapshot.isSymbolicLink() || !snapshot.isDirectory()) {
    throw new Error("Invalid sandbox snapshot directory");
  }

  const realSnapshot = await fs.realpath(snapshotPath);
  const relative = path.relative(workspaceRoot, realSnapshot);

  if (
    relative.startsWith("..") ||
    path.isAbsolute(relative) ||
    !path.basename(realSnapshot).startsWith(".codepilot-sandbox-")
  ) {
    throw new Error("Only CodePilot sandbox snapshots may be mounted");
  }

  return realSnapshot;
}

export async function executeInDockerSandbox(
  snapshotPath: string,
  options: DockerExecutionOptions = {}
): Promise<DockerExecutionResult> {
  const { timeoutMs, stopTimeoutSeconds } = validateOptions(options);

  if (options.signal?.aborted) {
    throw options.signal.reason ?? new Error("Docker test execution aborted");
  }

  const safeSnapshot = await validateSnapshot(snapshotPath);
  const containerName = `codepilot-test-${randomUUID()}`;
  options.onContainerName?.(containerName);

  // Cancellation may happen during snapshot validation or the callback.
  // Check again before starting Docker so no container can be created.
  if (options.signal?.aborted) {
    throw options.signal.reason ?? new Error("Docker test execution aborted");
  }

  const args = [
    "run",
    "--rm",
    "--name", containerName,
    "--pull", "never",
    "--log-driver", "none",
    "--network", "none",
    "--memory", "256m",
    "--memory-swap", "256m",
    "--cpus", "1",
    "--pids-limit", "64",
    "--read-only",
    "--tmpfs", "/tmp:rw,nosuid,nodev,size=64m,uid=1000,gid=1000,mode=1777",
    "--security-opt", "no-new-privileges",
    "--cap-drop", "ALL",
    "--user", "node",
    "--env", "HOME=/tmp",
    "--env", "npm_config_cache=/tmp/npm-cache",
    "--mount",
    `type=bind,source=${safeSnapshot},target=/workspace,readonly`,
    "--workdir", "/workspace",
    IMAGE,
    "npm",
    "test",
  ];

  return new Promise((resolve, reject) => {
    const child = spawn("docker", args, {
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        PATH: process.env.PATH ?? "",
        HOME: process.env.HOME ?? "",
        TMPDIR: process.env.TMPDIR ?? "/tmp",
      },
    });

    let stdout = "";
    let stderr = "";
    let outputSize = 0;
    let outputTruncated = false;
    let timedOut = false;
    let settled = false;
    let stopPromise: Promise<void> | undefined;
    let forceKillTimer: ReturnType<typeof setTimeout> | undefined;

    const requestStop = () => {
      stopPromise ??= stopContainer(
        containerName,
        stopTimeoutSeconds
      );

      // Stop the Docker CLI as well as the daemon-managed container.
      // The close handler performs a final forced container removal.
      child.kill("SIGTERM");

      forceKillTimer ??= setTimeout(() => {
        if (!settled) {
          child.kill("SIGKILL");
        }
      }, 2_000);
    };

    const cleanup = () => {
      clearTimeout(timeout);
      if (forceKillTimer) clearTimeout(forceKillTimer);
      options.signal?.removeEventListener("abort", abortHandler);
    };

    const abortHandler = () => {
      requestStop();
    };

    const appendOutput = (
      current: string,
      chunk: Buffer
    ): string => {
      const remaining = MAX_OUTPUT_SIZE - outputSize;

      if (remaining <= 0) {
        outputTruncated = true;
        return current;
      }

      const acceptedBytes = chunk.subarray(0, remaining);
      const accepted = acceptedBytes.toString("utf8");

      outputSize += acceptedBytes.length;

      if (acceptedBytes.length < chunk.length) {
        outputTruncated = true;
      }

      return current + accepted;
    };

    child.stdout.on("data", (chunk: Buffer) => {
      stdout = appendOutput(stdout, chunk);
    });

    child.stderr.on("data", (chunk: Buffer) => {
      stderr = appendOutput(stderr, chunk);
    });

    const timeout = setTimeout(() => {
      timedOut = true;
      requestStop();
    }, timeoutMs);

    options.signal?.addEventListener("abort", abortHandler, { once: true });

    if (options.signal?.aborted) {
      abortHandler();
    }

    const cleanupContainer = async (): Promise<void> => {
      if (stopPromise) {
        try {
          await stopPromise;
        } catch {
          // Cleanup must not hide the Docker execution result.
        }
      }

      await removeContainer(containerName);
    };

    const completeExecution = (exitCode: number | null): void => {
      if (options.signal?.aborted) {
        reject(
          options.signal.reason ??
            new Error("Docker test execution aborted")
        );
        return;
      }

      const passed = exitCode === 0 && !timedOut;

      resolve({
        status: timedOut
          ? "timeout"
          : passed
            ? "passed"
            : "failed",
        passed,
        exitCode,
        timedOut,
        outputTruncated,
        stdout,
        stderr,
      });
    };

    child.once("error", (error) => {
      if (settled) return;
      settled = true;
      cleanup();

      // EventEmitter does not await async listeners. Handle both outcomes.
      void cleanupContainer().then(
        () => reject(error),
        () => reject(error)
      );
    });

    child.once("close", (exitCode) => {
      if (settled) return;
      settled = true;
      cleanup();

      // Cleanup is best-effort; preserve the process result either way.
      void cleanupContainer().then(
        () => completeExecution(exitCode),
        () => completeExecution(exitCode)
      );
    });
  });
}
