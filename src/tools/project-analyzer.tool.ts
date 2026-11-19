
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
  ".turbo",
  "vendor",
]);

const ignoredFiles = new Set([
  ".env",
  ".env.local",
  ".env.production",
  ".env.development",
]);

const importantFiles = new Set([
  "package.json",
  "tsconfig.json",
  "vite.config.ts",
  "vite.config.js",
  "next.config.js",
  "next.config.ts",
  "webpack.config.js",
  "requirements.txt",
  "pyproject.toml",
  "Cargo.toml",
  "go.mod",
  "pom.xml",
  "build.gradle",
  "Dockerfile",
  "docker-compose.yml",
  "README.md",
  ".gitignore",
]);

const MAX_FILES = 1000;
const MAX_DEPTH = 8;

export const projectAnalyzerTool = {
  name: "analyze_project",

  description:
    "Analyze repository structure, files, directories, extensions and project type.",

  schema,

  async execute(input: unknown) {
    const { path: projectPath } = schema.parse(input);

    const rootPath = await resolveWorkspacePath(projectPath);
    const rootStats = await fs.stat(rootPath);

    if (!rootStats.isDirectory()) {
      throw new Error("Project path must be a directory");
    }

    const files: string[] = [];
    const directories: string[] = [];
    const extensions: Record<string, number> = {};
    const configFiles: string[] = [];

    let stoppedEarly = false;

    async function scan(
      currentPath: string,
      relativePath: string,
      depth: number
    ): Promise<void> {
      if (depth > MAX_DEPTH || files.length >= MAX_FILES) {
        stoppedEarly = true;
        return;
      }

      const entries = await fs.readdir(currentPath, {
        withFileTypes: true,
      });

      for (const entry of entries) {
        if (files.length >= MAX_FILES) {
          stoppedEarly = true;
          return;
        }

        if (entry.isSymbolicLink()) continue;

        const childRelativePath = relativePath
          ? `${relativePath}/${entry.name}`
          : entry.name;

        const absolutePath = path.join(
          currentPath,
          entry.name
        );

        if (entry.isDirectory()) {
          if (ignoredDirectories.has(entry.name)) continue;

          directories.push(childRelativePath);

          await scan(
            absolutePath,
            childRelativePath,
            depth + 1
          );

          continue;
        }

        if (!entry.isFile()) continue;
        if (ignoredFiles.has(entry.name)) continue;

        files.push(childRelativePath);

        if (importantFiles.has(entry.name)) {
          configFiles.push(childRelativePath);
        }

        const extension =
          path.extname(entry.name).toLowerCase() ||
          "[no extension]";

        extensions[extension] =
          (extensions[extension] ?? 0) + 1;
      }
    }

    await scan(rootPath, "", 0);

    const rootFiles = files.filter(
      (file) => !file.includes("/")
    );

    let projectType = "Unknown";

    if (rootFiles.includes("package.json")) {
      projectType = "Node.js / JavaScript / TypeScript";
    } else if (
      rootFiles.includes("pyproject.toml") ||
      rootFiles.includes("requirements.txt")
    ) {
      projectType = "Python";
    } else if (rootFiles.includes("Cargo.toml")) {
      projectType = "Rust";
    } else if (rootFiles.includes("go.mod")) {
      projectType = "Go";
    } else if (
      rootFiles.includes("pom.xml") ||
      rootFiles.includes("build.gradle")
    ) {
      projectType = "Java";
    }

    return {
      project: projectPath,
      projectType,

      summary: {
        totalFiles: files.length,
        totalDirectories: directories.length,
        stoppedEarly,
      },

      rootFiles,
      directories,
      files,
      extensions,
      configFiles,
    };
  },
};
