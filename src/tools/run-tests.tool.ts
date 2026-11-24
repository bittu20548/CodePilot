
import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { z } from "zod";
import { resolveWorkspacePath } from "../security/workspace";

const schema = z.object({
  path: z.string().min(1).max(500),
});

const TIMEOUT_MS = 60_000;
const FORCE_KILL_DELAY_MS = 5_000;
const MAX_OUTPUT_SIZE = 100_000;

export interface RunTestsOptions {
  timeoutMs?: number;
  forceKillDelayMs?: number;
}

export const runTestsTool = {
  name: "run_tests",

  description:
    "Run the npm test script in a trusted Node.js project and capture its output.",

  schema,

  async execute(input: unknown, options: RunTestsOptions = {}) {
    const { path: projectPath } = schema.parse(input);

    const projectRoot =
      await resolveWorkspacePath(projectPath);

    const stats = await fs.stat(projectRoot);

    if (!stats.isDirectory()) {
      throw new Error("Project path must be a directory");
    }

    const packagePath = await resolveWorkspacePath(
      path.join(projectPath, "package.json")
    );

    let packageJson: {
      scripts?: Record<string, string>;
    };

    try {
      const content = await fs.readFile(
        packagePath,
        "utf-8"
      );

      packageJson = JSON.parse(content);
    } catch {
      throw new Error(
        "A valid package.json is required"
      );
    }

    const testScript = packageJson.scripts?.test;

    if (
      typeof testScript !== "string" ||
      !testScript.trim()
    ) {
      return {
        project: projectPath,
        status: "not_configured",
        passed: false,
        message: "No npm test script is configured.",
      };
    }

    const npmCommand =
      process.platform === "win32" ? "npm.cmd" : "npm";

    return new Promise((resolve, reject) => {
      const child = spawn(
        npmCommand,
        ["test"],
        {
          cwd: projectRoot,
          shell: false,
          windowsHide: true,
          detached: process.platform !== "win32",
          env: {
            PATH: process.env.PATH ?? "",
            HOME: process.env.HOME ?? "",
            TMPDIR: process.env.TMPDIR ?? "/tmp",
            CI: "true",
          },
        }
      );

      let stdout = "";
      let stderr = "";
      let outputSize = 0;
      let timedOut = false;
      let outputTruncated = false;

      const appendOutput = (
        current: string,
        chunk: Buffer
      ) => {
        const remaining =
          MAX_OUTPUT_SIZE - outputSize;

        if (remaining <= 0) {
          outputTruncated = true;
          return current;
        }

        const text = chunk.toString("utf-8");
        const accepted = text.slice(0, remaining);

        outputSize += accepted.length;

        if (accepted.length < text.length) {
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

      let forceKillTimeout: ReturnType<typeof setTimeout> | undefined;

      const killProcess = (signal: NodeJS.Signals) => {
        if (process.platform !== "win32" && child.pid) {
          try {
            process.kill(-child.pid, signal);
          } catch {
            child.kill(signal);
          }
        } else {
          child.kill(signal);
        }
      };

      const timeout = setTimeout(() => {
        timedOut = true;

        // First request graceful shutdown.
        killProcess("SIGTERM");

        // Force termination if the process ignores SIGTERM.
        forceKillTimeout = setTimeout(() => {
          killProcess("SIGKILL");
        }, options.forceKillDelayMs ?? FORCE_KILL_DELAY_MS);
      }, options.timeoutMs ?? TIMEOUT_MS);

      child.on("error", (error) => {
        clearTimeout(timeout);
        if (forceKillTimeout) clearTimeout(forceKillTimeout);
        reject(error);
      });

      child.on("close", (exitCode) => {
        clearTimeout(timeout);
        if (forceKillTimeout) clearTimeout(forceKillTimeout);

        const passed =
          exitCode === 0 && !timedOut;

        resolve({
          project: projectPath,
          command: "npm test",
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
      });
    });
  },
};
