
import { z } from "zod";
import { buildDependencyGraph } from "../analysis/dependency-graph";
import { analyzeImpact } from "../analysis/impact-analyzer";
import { analyzeSymbolImpact } from "../analysis/symbol-impact-analyzer";
import { resolveWorkspacePath } from "../security/workspace";
import { projectAnalyzerTool } from "./project-analyzer.tool";
import { dependencyAnalyzerTool } from "./dependency-analyzer.tool";
import { entryPointAnalyzerTool } from "./entry-point-analyzer.tool";
import { importExportAnalyzerTool } from "./import-export-analyzer.tool";

const schema = z.object({
  path: z.string().min(1).max(500),
  targetFile: z.string().min(1).max(500).optional(),
  targetSymbol: z.string().min(1).max(200).optional(),
});

type Data = Record<string, any>;

interface AnalysisResult {
  status: "completed" | "failed";
  data?: Data;
  error?: string;
}

interface AnalyzerTool {
  execute(input: unknown): Promise<unknown>;
}

async function runAnalyzer(
  tool: AnalyzerTool,
  projectPath: string
): Promise<AnalysisResult> {
  try {
    const result = await tool.execute({
      path: projectPath,
    });

    return {
      status: "completed",
      data: result as Data,
    };
  } catch (error) {
    return {
      status: "failed",
      error:
        error instanceof Error
          ? error.message
          : "Unknown analyzer error",
    };
  }
}

function getArray(
  data: Data | undefined,
  key: string
): any[] {
  const value = data?.[key];

  return Array.isArray(value) ? value : [];
}

function buildRepositoryContext(
  structure: Data | undefined,
  dependencies: Data | undefined,
  entryPoints: Data | undefined,
  imports: Data | undefined,
  dependencyGraph: Data | null,
  impactAnalysis: Data | null,
  symbolImpactAnalysis: Data | null
): string {
  const lines: string[] = [];

  const structureSummary = structure?.summary ?? {};
  const dependencySummary = dependencies?.summary ?? {};
  const importSummary = imports?.summary ?? {};

  lines.push("# Repository Overview");
  lines.push("");

  lines.push(
    `Project type: ${structure?.projectType ?? "Unknown"}`
  );

  if (dependencies?.package) {
    lines.push(
      `Project name: ${dependencies.package.name ?? "Unknown"}`
    );

    lines.push(
      `Project version: ${dependencies.package.version ?? "Unknown"}`
    );

    lines.push(
      `Module type: ${dependencies.package.type ?? "Unknown"}`
    );
  }

  lines.push("");
  lines.push("## Project Structure");

  lines.push(
    `Total files: ${structureSummary.totalFiles ?? 0}`
  );

  lines.push(
    `Total directories: ${structureSummary.totalDirectories ?? 0}`
  );

  lines.push("");
  lines.push("Root files:");

  for (const file of getArray(structure, "rootFiles")) {
    lines.push(`- ${file}`);
  }

  lines.push("");
  lines.push("Important configuration files:");

  for (const file of getArray(structure, "configFiles")) {
    lines.push(`- ${file}`);
  }

  lines.push("");
  lines.push("## File Extensions");

  const extensions = structure?.extensions ?? {};

  for (const [extension, count] of Object.entries(extensions)) {
    lines.push(`- ${extension}: ${count}`);
  }

  lines.push("");
  lines.push("## Dependencies");

  lines.push(
    `Runtime dependencies: ${dependencySummary.dependencies ?? 0}`
  );

  lines.push(
    `Development dependencies: ${dependencySummary.devDependencies ?? 0}`
  );

  lines.push(
    `Peer dependencies: ${dependencySummary.peerDependencies ?? 0}`
  );

  lines.push(
    `Optional dependencies: ${dependencySummary.optionalDependencies ?? 0}`
  );

  lines.push(
    `Package manager: ${dependencies?.packageManager ?? "Unknown"}`
  );

  const scripts = dependencies?.scripts ?? {};

  lines.push("");
  lines.push("Available scripts:");

  for (const [name, command] of Object.entries(scripts)) {
    lines.push(`- ${name}: ${command}`);
  }

  lines.push("");
  lines.push("Runtime dependencies:");

  for (const [name, version] of Object.entries(
    dependencies?.dependencies ?? {}
  )) {
    lines.push(`- ${name}: ${version}`);
  }

  lines.push("");
  lines.push("Development dependencies:");

  for (const [name, version] of Object.entries(
    dependencies?.devDependencies ?? {}
  )) {
    lines.push(`- ${name}: ${version}`);
  }

  lines.push("");
  lines.push("## Entry Point Candidates");

  const candidates = getArray(entryPoints, "entryPoints");

  if (candidates.length === 0) {
    lines.push("No entry point candidates detected.");
  } else {
    for (const candidate of candidates) {
      lines.push(
        `- ${candidate.file} (source: ${candidate.source}, confidence: ${candidate.confidence})`
      );
    }
  }

  lines.push("");
  lines.push("## Import Relationships");

  lines.push(
    `Total relationships: ${importSummary.totalRelationships ?? 0}`
  );

  lines.push(
    `Internal imports: ${importSummary.internalImports ?? 0}`
  );

  lines.push(
    `External imports: ${importSummary.externalImports ?? 0}`
  );

  lines.push(
    `Unresolved imports: ${importSummary.unresolvedImports ?? 0}`
  );

  for (const relationship of getArray(imports, "relationships")) {
    lines.push(
      `- ${relationship.from} -> ${relationship.to ?? "Unresolved"}`
    );

    lines.push(
      `  Import: ${relationship.specifier} (${relationship.syntax}, ${relationship.type})`
    );
  }

  lines.push("");
  lines.push("## File Exports");

  for (const item of getArray(imports, "fileExports")) {
    if (item.exports?.length > 0) {
      lines.push(
        `- ${item.file}: ${item.exports.join(", ")}`
      );
    }
  }

  lines.push("");
  lines.push("## Dependency Graph");

  if (dependencyGraph) {
    lines.push(
      `Total nodes: ${dependencyGraph.summary.totalNodes}`
    );

    lines.push(
      `Total edges: ${dependencyGraph.summary.totalEdges}`
    );

    lines.push(
      `Isolated files: ${dependencyGraph.summary.isolatedFiles}`
    );

    for (const node of dependencyGraph.nodes) {
      lines.push(
        `- ${node.file}: dependencies [${node.dependencies.join(", ")}], dependents [${node.dependents.join(", ")}]`
      );
    }
  } else {
    lines.push("Dependency graph could not be generated.");
  }

  lines.push("");
  lines.push("## File Impact Analysis");

  if (impactAnalysis) {
    lines.push(`Target file: ${impactAnalysis.targetFile}`);
    lines.push(`File exists: ${impactAnalysis.exists}`);

    lines.push(
      `Direct dependents: ${impactAnalysis.directDependents.join(", ") || "None"}`
    );

    lines.push(
      `Indirect dependents: ${impactAnalysis.indirectDependents.join(", ") || "None"}`
    );

    lines.push(
      `Total affected files: ${impactAnalysis.summary.totalAffected}`
    );
  } else {
    lines.push("File impact analysis could not be generated.");
  }

  lines.push("");
  lines.push("## Symbol Impact Analysis");

  if (symbolImpactAnalysis) {
    lines.push(
      `Target symbol: ${symbolImpactAnalysis.target.name}`
    );

    lines.push(
      `Target file: ${symbolImpactAnalysis.target.file}`
    );

    lines.push(
      `Target found: ${symbolImpactAnalysis.summary.targetFound}`
    );

    lines.push(
      `Total affected symbols: ${symbolImpactAnalysis.summary.totalAffectedSymbols}`
    );

    lines.push(
      `Total affected files: ${symbolImpactAnalysis.summary.totalAffectedFiles}`
    );

    lines.push(
      `Maximum dependency depth: ${symbolImpactAnalysis.summary.maxDepth}`
    );

    lines.push("");
    lines.push("Affected symbols:");

    for (const symbol of symbolImpactAnalysis.affectedSymbols) {
      lines.push(
        `- ${symbol.file}:${symbol.name} (depth: ${symbol.depth})`
      );
    }

    lines.push("");
    lines.push("Affected files:");

    for (const file of symbolImpactAnalysis.affectedFiles) {
      lines.push(`- ${file}`);
    }
  } else {
    lines.push(
      "Symbol impact analysis was not requested or could not be generated."
    );
  }

  lines.push("");
  lines.push("## Analysis Limitations");

  lines.push(
    "- Entry points are candidates, not guaranteed runtime entry points."
  );

  lines.push(
    "- Import relationships are based on static analysis."
  );

  lines.push(
    "- Complex syntax and path aliases may not be fully resolved."
  );

  lines.push(
    "- Symbol impact analysis only considers dependencies represented in the symbol graph."
  );

  lines.push(
    "- This analysis does not execute repository code."
  );

  return lines.join("\n");
}

export const repositoryAnalyzerTool = {
  name: "analyze_repository",

  description:
    "Analyze an entire repository by combining project structure, dependencies, entry points, imports, exports, dependency graphs, file impact analysis and symbol-level impact analysis.",

  schema,

  async execute(input: unknown) {
    const {
      path: projectPath,
      targetFile,
      targetSymbol,
    } = schema.parse(input);

    if (targetSymbol && !targetFile) {
      throw new Error("targetFile is required when targetSymbol is provided");
    }

    if (targetFile) {
      // Reject absolute paths before combining them with the project path.
      if (
        targetFile.startsWith("/") ||
        targetFile.startsWith("\\") ||
        /^[A-Za-z]:[\\/]/.test(targetFile)
      ) {
        throw new Error("Invalid target file path");
      }

      // Validate the target path using the existing workspace security utility.
      // ENOENT is allowed so unknown files can return exists: false.
      try {
        await resolveWorkspacePath(`${projectPath}/${targetFile}`);
      } catch (error) {
        const errorCode =
          typeof error === "object" && error !== null && "code" in error
            ? error.code
            : undefined;

        if (errorCode !== "ENOENT") {
          throw error;
        }
      }
    }

    const [
      structureResult,
      dependencyResult,
      entryPointResult,
      importExportResult,
    ] = await Promise.all([
      runAnalyzer(projectAnalyzerTool, projectPath),
      runAnalyzer(dependencyAnalyzerTool, projectPath),
      runAnalyzer(entryPointAnalyzerTool, projectPath),
      runAnalyzer(importExportAnalyzerTool, projectPath),
    ]);

    const results = {
      structure: structureResult,
      dependencies: dependencyResult,
      entryPoints: entryPointResult,
      importsExports: importExportResult,
    };

    const allResults = Object.values(results);

    const completed = allResults.filter(
      (result) => result.status === "completed"
    ).length;

    const failed = allResults.filter(
      (result) => result.status === "failed"
    ).length;

    const structure = structureResult.data;
    const dependencies = dependencyResult.data;
    const entryPoints = entryPointResult.data;
    const imports = importExportResult.data;

    const dependencyGraph =
      imports?.relationships && imports?.fileExports
        ? buildDependencyGraph({
            relationships: imports.relationships,
            fileExports: imports.fileExports,
          })
        : null;

    // Existing file-level impact analysis.
    const impactAnalysis =
      dependencyGraph && targetFile
        ? analyzeImpact(dependencyGraph, targetFile)
        : null;

    // New symbol-level impact analysis.
    const symbolGraph =
      imports?.symbolAnalysis?.dependencyGraph ?? null;

    const symbolImpactAnalysis =
      symbolGraph && targetFile && targetSymbol
        ? analyzeSymbolImpact(
            symbolGraph,
            targetFile,
            targetSymbol
          )
        : null;

    const repositoryContext = buildRepositoryContext(
      structure,
      dependencies,
      entryPoints,
      imports,
      dependencyGraph,
      impactAnalysis,
      symbolImpactAnalysis
    );

    return {
      project: projectPath,

      status: failed === 0 ? "completed" : "partial",

      summary: {
        analyzersRun: 4,
        analyzersCompleted: completed,
        analyzersFailed: failed,

        totalFiles:
          structure?.summary?.totalFiles ?? 0,

        totalDirectories:
          structure?.summary?.totalDirectories ?? 0,

        totalDependencies:
          dependencies?.summary?.total ?? 0,

        entryPointCandidates:
          getArray(entryPoints, "entryPoints").length,

        importRelationships:
          imports?.summary?.totalRelationships ?? 0,
      },

      analysis: {
        ...results,
        dependencyGraph,
        impactAnalysis,
        symbolImpactAnalysis,
      },

      repositoryContext,
    };
  },
};
