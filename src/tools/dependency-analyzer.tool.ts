
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { resolveWorkspacePath } from "../security/workspace";

const schema = z.object({
  path: z.string().min(1).max(500),
});

function asRecord(
  value: unknown
): Record<string, unknown> {
  if (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value)
  ) {
    return value as Record<string, unknown>;
  }

  return {};
}

export const dependencyAnalyzerTool = {
  name: "analyze_dependencies",

  description:
    "Analyze package.json dependencies, versions, scripts and package manager.",

  schema,

  async execute(input: unknown) {
    const { path: projectPath } = schema.parse(input);

    const packagePath = await resolveWorkspacePath(
      path.join(projectPath, "package.json")
    );

    const stats = await fs.stat(packagePath);

    if (!stats.isFile()) {
      throw new Error("package.json is not a regular file");
    }

    if (stats.size > 1024 * 1024) {
      throw new Error("package.json exceeds 1 MB");
    }

    const content = await fs.readFile(
      packagePath,
      "utf-8"
    );

    let parsed: unknown;

    try {
      parsed = JSON.parse(content);
    } catch {
      throw new Error("Invalid package.json format");
    }

    const pkg = asRecord(parsed);

    const dependencies = asRecord(pkg.dependencies);
    const devDependencies = asRecord(pkg.devDependencies);
    const peerDependencies = asRecord(pkg.peerDependencies);
    const optionalDependencies = asRecord(
      pkg.optionalDependencies
    );

    const scripts = asRecord(pkg.scripts);
    const engines = asRecord(pkg.engines);

    const lockFileNames = [
      "package-lock.json",
      "yarn.lock",
      "pnpm-lock.yaml",
      "bun.lock",
      "bun.lockb",
    ];

    const projectDirectory = path.dirname(packagePath);
    const foundLockFiles: string[] = [];

    for (const file of lockFileNames) {
      try {
        const filePath = path.join(projectDirectory, file);
        const fileStats = await fs.lstat(filePath);

        if (
          fileStats.isFile() &&
          !fileStats.isSymbolicLink()
        ) {
          foundLockFiles.push(file);
        }
      } catch {
        // Lock file does not exist.
      }
    }

    let packageManager =
      typeof pkg.packageManager === "string"
        ? pkg.packageManager
        : "unknown";

    if (packageManager === "unknown") {
      if (foundLockFiles.includes("pnpm-lock.yaml")) {
        packageManager = "pnpm";
      } else if (foundLockFiles.includes("yarn.lock")) {
        packageManager = "yarn";
      } else if (
        foundLockFiles.includes("bun.lock") ||
        foundLockFiles.includes("bun.lockb")
      ) {
        packageManager = "bun";
      } else if (
        foundLockFiles.includes("package-lock.json")
      ) {
        packageManager = "npm";
      }
    }

    const total =
      Object.keys(dependencies).length +
      Object.keys(devDependencies).length +
      Object.keys(peerDependencies).length +
      Object.keys(optionalDependencies).length;

    return {
      project: projectPath,

      package: {
        name: pkg.name ?? "unknown",
        version: pkg.version ?? "unknown",
        description: pkg.description ?? null,
        private: pkg.private ?? false,
        type: pkg.type ?? "commonjs",
      },

      packageManager,
      lockFiles: foundLockFiles,

      summary: {
        dependencies: Object.keys(dependencies).length,
        devDependencies: Object.keys(devDependencies).length,
        peerDependencies: Object.keys(peerDependencies).length,
        optionalDependencies: Object.keys(optionalDependencies).length,
        total,
      },

      dependencies,
      devDependencies,
      peerDependencies,
      optionalDependencies,

      scripts,
      engines,
      workspaces: pkg.workspaces ?? null,
    };
  },
};
