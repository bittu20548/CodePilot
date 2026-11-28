import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { resolveWorkspacePath } from "../security/workspace";
import { createSandboxWorkspace } from "../services/docker-sandbox.service";
import { executeInDockerSandbox } from "../services/docker-execution.service";
import type { ToolExecutionOptions } from "./tool.types";

const schema = z.object({
  path: z.string().min(1).max(500),
});

const TIMEOUT_MS = 60_000;

export interface RunTestsOptions extends ToolExecutionOptions {
  timeoutMs?: number;
  stopTimeoutSeconds?: number;
}

export const runTestsTool = {
  name: "run_tests",

  description:
    "Run npm tests inside an isolated Docker container with network access disabled and resource limits.",

  schema,

  async execute(input: unknown, options: RunTestsOptions = {}) {
    const { path: projectPath } = schema.parse(input);

    const projectRoot = await resolveWorkspacePath(projectPath);
    const stats = await fs.stat(projectRoot);

    if (!stats.isDirectory()) {
      throw new Error("Project path must be a directory");
    }

    const packagePath = await resolveWorkspacePath(
      path.join(projectPath, "package.json")
    );

    let packageJson: {
      scripts?: Record<string, string>;
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };

    try {
      const content = await fs.readFile(packagePath, "utf-8");
      packageJson = JSON.parse(content);
    } catch {
      throw new Error("A valid package.json is required");
    }

    const testScript = packageJson.scripts?.test;

    if (typeof testScript !== "string" || !testScript.trim()) {
      return {
        project: projectPath,
        status: "not_configured",
        passed: false,
        message: "No npm test script is configured.",
      };
    }

    const dependencyCount =
      Object.keys(packageJson.dependencies ?? {}).length +
      Object.keys(packageJson.devDependencies ?? {}).length;

    if (dependencyCount > 0) {
      return {
        project: projectPath,
        command: "npm test",
        status: "dependencies_not_supported",
        passed: false,
        message:
          "This Docker runner currently supports projects without declared npm dependencies. Dependency installation is not enabled because the test container has no network access.",
      };
    }

    const snapshot = await createSandboxWorkspace(projectPath, options.signal);

    try {
      const result = await executeInDockerSandbox(snapshot.path, {
        timeoutMs: options.timeoutMs ?? TIMEOUT_MS,
        stopTimeoutSeconds: options.stopTimeoutSeconds ?? 2,
        signal: options.signal,
      });

      return {
        project: projectPath,
        command: "npm test",
        ...result,
      };
    } finally {
      await snapshot.cleanup();
    }
  },
};
