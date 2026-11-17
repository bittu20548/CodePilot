
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { resolveWorkspacePath } from "../security/workspace";

const schema = z.object({
  path: z.string().min(1).max(500),
});

const ignoredDirectories = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "coverage",
  ".next",
  "vendor",
]);

const sourceExtensions = new Set([
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
]);

interface PackageJson {
  main?: string;
  module?: string;
  browser?: string;
  bin?: string | Record<string, string>;
  exports?: unknown;
  scripts?: Record<string, string>;
}

interface EntryCandidate {
  file: string;
  source: string;
  confidence: "high" | "medium";
}

export const entryPointAnalyzerTool = {
  name: "analyze_entry_points",

  description:
    "Detect likely application entry points using package metadata, scripts, and conventional source filenames.",

  schema,

  async execute(input: unknown) {
    const { path: projectPath } = schema.parse(input);

    const rootPath = await resolveWorkspacePath(projectPath);
    const rootStats = await fs.stat(rootPath);

    if (!rootStats.isDirectory()) {
      throw new Error("Project path must be a directory");
    }

    const files = new Set<string>();
    const candidates = new Map<string, EntryCandidate>();

    // Collect source files without executing them.
    async function scan(
      directory: string,
      relativeDirectory: string,
      depth: number
    ): Promise<void> {
      if (depth > 8 || files.size >= 1000) return;

      const entries = await fs.readdir(directory, {
        withFileTypes: true,
      });

      for (const entry of entries) {
        if (files.size >= 1000) break;
        if (entry.isSymbolicLink()) continue;

        const relativePath = relativeDirectory
          ? `${relativeDirectory}/${entry.name}`
          : entry.name;

        const absolutePath = path.join(directory, entry.name);

        if (entry.isDirectory()) {
          if (ignoredDirectories.has(entry.name)) continue;

          await scan(absolutePath, relativePath, depth + 1);
          continue;
        }

        if (entry.isFile()) {
          files.add(relativePath);
        }
      }
    }

    await scan(rootPath, "", 0);

    function addCandidate(
      file: string,
      source: string,
      confidence: "high" | "medium"
    ) {
      const normalized = file.replace(/\\/g, "/").replace(/^\.\//, "");

      if (!files.has(normalized)) return;

      const existing = candidates.get(normalized);

      if (!existing || confidence === "high") {
        candidates.set(normalized, {
          file: normalized,
          source,
          confidence,
        });
      }
    }

    // Read package.json safely.
    let packageJson: PackageJson = {};

    try {
      const packagePath = await resolveWorkspacePath(
        `${projectPath}/package.json`
      );

      const stats = await fs.stat(packagePath);

      if (stats.size > 1024 * 1024) {
        throw new Error("package.json exceeds 1 MB");
      }

      packageJson = JSON.parse(
        await fs.readFile(packagePath, "utf-8")
      ) as PackageJson;
    } catch (error) {
      if (
        error instanceof SyntaxError ||
        (error instanceof Error &&
          error.message.includes("exceeds 1 MB"))
      ) {
        throw error;
      }

      // package.json may not exist.
    }

    // 1. Package metadata.
    const metadataPaths: string[] = [];

    function collectPaths(value: unknown): void {
      if (typeof value === "string") {
        if (
          value.startsWith("./") &&
          sourceExtensions.has(path.extname(value))
        ) {
          metadataPaths.push(value.slice(2));
        }
        return;
      }

      if (Array.isArray(value)) {
        value.forEach(collectPaths);
        return;
      }

      if (value && typeof value === "object") {
        Object.values(value).forEach(collectPaths);
      }
    }

    collectPaths(packageJson.main);
    collectPaths(packageJson.module);
    collectPaths(packageJson.browser);
    collectPaths(packageJson.bin);
    collectPaths(packageJson.exports);

    for (const file of metadataPaths) {
      addCandidate(file, "package.json metadata", "high");
    }

    // 2. Detect source paths mentioned in package scripts.
    const scripts = packageJson.scripts ?? {};

    for (const [scriptName, command] of Object.entries(scripts)) {
      const matches = command.matchAll(
        /(?:^|[\s"'=])((?:\.\/)?[A-Za-z0-9_./-]+\.(?:js|jsx|mjs|cjs|ts|tsx|mts|cts))(?=$|[\s"';&|])/g
      );

      for (const match of matches) {
        const file = match[1];

        if (file) {
          addCandidate(
            file,
            `package.json script: ${scriptName}`,
            "high"
          );
        }
      }
    }

    // 3. Conventional entry-point filenames.
    const conventionalNames = [
      "src/server.ts",
      "src/server.js",
      "src/index.ts",
      "src/index.js",
      "src/main.ts",
      "src/main.js",
      "server.ts",
      "server.js",
      "index.ts",
      "index.js",
      "main.ts",
      "main.js",
      "app.ts",
      "app.js",
    ];

    for (const file of conventionalNames) {
      addCandidate(
        file,
        "conventional filename",
        "medium"
      );
    }

    const results = Array.from(candidates.values());

    return {
      project: projectPath,

      summary: {
        scannedFiles: files.size,
        candidateCount: results.length,
        packageJsonFound: files.has("package.json"),
      },

      entryPoints: results,

      note:
        "These are likely entry points based on static clues. Actual runtime entry points require further validation.",
    };
  },
};
