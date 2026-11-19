
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { resolveWorkspacePath } from "../security/workspace";

const schema = z.object({
  path: z.string().min(1).max(500),
});

const extensions = [
  ".js", ".jsx", ".mjs", ".cjs",
  ".ts", ".tsx", ".mts", ".cts",
];

const ignoredDirectories = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "coverage",
  ".next",
  "vendor",
]);

const MAX_FILES = 1000;
const MAX_DEPTH = 8;
const MAX_FILE_SIZE = 1024 * 1024;

interface ImportReference {
  specifier: string;
  syntax: string;
}

function extractImports(source: string): ImportReference[] {
  const imports: ImportReference[] = [];

  const patterns = [
    {
      syntax: "import",
      regex: /\bimport\s+(?:[\s\S]*?\s+from\s*)?["']([^"']+)["']/g,
    },
    {
      syntax: "export-from",
      regex: /\bexport\s+[\s\S]*?\s+from\s*["']([^"']+)["']/g,
    },
    {
      syntax: "require",
      regex: /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g,
    },
    {
      syntax: "dynamic-import",
      regex: /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
    },
  ];

  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern.regex)) {
      if (match[1]) {
        imports.push({
          specifier: match[1],
          syntax: pattern.syntax,
        });
      }
    }
  }

  // Remove duplicate references.
  return Array.from(
    new Map(
      imports.map((item) => [
        `${item.syntax}:${item.specifier}`,
        item,
      ])
    ).values()
  );
}

function extractExports(source: string): string[] {
  const exports = new Set<string>();

  const declarationPattern =
    /\bexport\s+(?:declare\s+)?(?:async\s+)?(?:function|class|const|let|var)\s+([A-Za-z_$][\w$]*)/g;

  for (const match of source.matchAll(declarationPattern)) {
    if (match[1]) exports.add(match[1]);
  }

  const namedPattern = /\bexport\s*\{\s*([^}]+)\s*\}/g;

  for (const match of source.matchAll(namedPattern)) {
    if (!match[1]) continue;

    for (const item of match[1].split(",")) {
      const parts = item.trim().split(/\s+as\s+/);
      const exportedName = parts[1] ?? parts[0];

      if (exportedName) exports.add(exportedName.trim());
    }
  }

  if (/\bexport\s+default\b/.test(source)) {
    exports.add("default");
  }

  if (/\bmodule\.exports\s*=/.test(source)) {
    exports.add("module.exports");
  }

  const commonJsPattern =
    /\bexports\.([A-Za-z_$][\w$]*)\s*=/g;

  for (const match of source.matchAll(commonJsPattern)) {
    if (match[1]) exports.add(match[1]);
  }

  return Array.from(exports);
}

function resolveRelativeImport(
  importer: string,
  specifier: string,
  fileSet: Set<string>
): string | null {
  const base = path.posix.normalize(
    path.posix.join(path.posix.dirname(importer), specifier)
  );

  const candidates = [base];

  for (const extension of extensions) {
    candidates.push(base + extension);
    candidates.push(path.posix.join(base, "index" + extension));
  }

  for (const candidate of candidates) {
    if (fileSet.has(candidate)) {
      return candidate;
    }
  }

  return null;
}

export const importExportAnalyzerTool = {
  name: "analyze_imports_exports",

  description:
    "Analyze source code imports, exports, and relationships between repository files.",

  schema,

  async execute(input: unknown) {
    const { path: projectPath } = schema.parse(input);

    const rootPath = await resolveWorkspacePath(projectPath);
    const rootStats = await fs.stat(rootPath);

    if (!rootStats.isDirectory()) {
      throw new Error("Project path must be a directory");
    }

    const files: string[] = [];
    let skippedLargeFiles = 0;
    let stoppedEarly = false;

    async function scan(
      directory: string,
      relativeDirectory: string,
      depth: number
    ): Promise<void> {
      if (depth > MAX_DEPTH || files.length >= MAX_FILES) {
        stoppedEarly = true;
        return;
      }

      const entries = await fs.readdir(directory, {
        withFileTypes: true,
      });

      for (const entry of entries) {
        if (files.length >= MAX_FILES) {
          stoppedEarly = true;
          return;
        }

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

        if (!entry.isFile()) continue;

        if (!extensions.includes(path.extname(entry.name))) {
          continue;
        }

        files.push(relativePath);
      }
    }

    await scan(rootPath, "", 0);

    const fileSet = new Set(files);
    const relationships: Array<{
      from: string;
      to: string | null;
      specifier: string;
      syntax: string;
      type: "internal" | "external" | "alias";
    }> = [];

    const fileExports: Array<{
      file: string;
      exports: string[];
    }> = [];

    for (const file of files) {
      const absolutePath = await resolveWorkspacePath(
        `${projectPath}/${file}`
      );

      const stats = await fs.stat(absolutePath);

      if (!stats.isFile()) continue;

      if (stats.size > MAX_FILE_SIZE) {
        skippedLargeFiles++;
        continue;
      }

      const source = await fs.readFile(absolutePath, "utf-8");

      const imports = extractImports(source);
      const exports = extractExports(source);

      fileExports.push({
        file,
        exports,
      });

      for (const item of imports) {
        let type: "internal" | "external" | "alias";
        let target: string | null = null;

        if (item.specifier.startsWith(".")) {
          type = "internal";

          target = resolveRelativeImport(
            file,
            item.specifier,
            fileSet
          );
        } else if (
          item.specifier.startsWith("@/") ||
          item.specifier.startsWith("~/") ||
          item.specifier.startsWith("/")
        ) {
          type = "alias";
        } else {
          type = "external";
        }

        relationships.push({
          from: file,
          to: target,
          specifier: item.specifier,
          syntax: item.syntax,
          type,
        });
      }
    }

    const internalCount = relationships.filter(
      (item) => item.type === "internal"
    ).length;

    const externalCount = relationships.filter(
      (item) => item.type === "external"
    ).length;

    const unresolvedCount = relationships.filter(
      (item) => item.type === "internal" && item.to === null
    ).length;

    return {
      project: projectPath,

      summary: {
        scannedFiles: files.length,
        totalRelationships: relationships.length,
        internalImports: internalCount,
        externalImports: externalCount,
        unresolvedImports: unresolvedCount,
        filesWithExports: fileExports.filter(
          (item) => item.exports.length > 0
        ).length,
        skippedLargeFiles,
        stoppedEarly,
      },

      relationships,
      fileExports,

      note:
        "Static analysis only. Aliases, complex syntax, and unresolved imports require further parsing or configuration-aware resolution.",
    };
  },
};
