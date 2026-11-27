type Data = Record<string, unknown>;

const MAX_FILES = 40;
const MAX_RELATIONSHIPS = 30;
const MAX_EXPORTS = 30;
const MAX_DEPENDENCIES = 20;
const MAX_REPORT_LENGTH = 9000;

function asRecord(value: unknown): Data {
  return typeof value === "object" && value !== null
    ? value as Data
    : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asText(value: unknown): string {
  return typeof value === "string" || typeof value === "number"
    ? String(value)
    : "Unknown";
}

function limitedList(
  values: unknown[],
  limit: number,
  format: (value: unknown) => string
): string[] {
  const output = values.slice(0, limit).map(format);

  if (values.length > limit) {
    output.push(`... ${values.length - limit} additional items omitted`);
  }

  return output;
}

function formatDependencies(value: unknown): string[] {
  const dependencies = asRecord(value);
  const entries = Object.entries(dependencies);

  return limitedList(
    entries,
    MAX_DEPENDENCIES,
    (entry) => {
      const [name, version] = entry as [string, unknown];
      return `${name}: ${asText(version)}`;
    }
  );
}

export function formatRepositoryAnalysisEvidence(
  value: unknown
): string {
  const root = asRecord(value);
  const summary = asRecord(root.summary);
  const analysis = asRecord(root.analysis);

  const structureResult = asRecord(analysis.structure);
  const dependencyResult = asRecord(analysis.dependencies);
  const entryResult = asRecord(analysis.entryPoints);
  const importsResult = asRecord(analysis.importsExports);

  const structure = asRecord(structureResult.data);
  const dependencies = asRecord(dependencyResult.data);
  const entryPoints = asRecord(entryResult.data);
  const imports = asRecord(importsResult.data);
  const packageInfo = asRecord(dependencies.package);

  const lines: string[] = [
    "REPOSITORY ANALYSIS — VERIFIED STATIC EVIDENCE",
    `Project: ${asText(root.project)}`,
    `Overall status: ${asText(root.status)}`,
    "",
    "ANALYZER STATUS",
    `Structure: ${asText(structureResult.status)}`,
    `Dependencies: ${asText(dependencyResult.status)}`,
    `Entry points: ${asText(entryResult.status)}`,
    `Imports/exports: ${asText(importsResult.status)}`,
    "",
    "SUMMARY",
    `Files: ${asText(summary.totalFiles)}`,
    `Directories: ${asText(summary.totalDirectories)}`,
    `Dependencies: ${asText(summary.totalDependencies)}`,
    `Entry-point candidates: ${asText(summary.entryPointCandidates)}`,
    `Import relationships: ${asText(summary.importRelationships)}`,
    "",
    "PROJECT STRUCTURE",
    `Project type: ${asText(structure.projectType)}`,
    `Project files (${asArray(structure.files).length} total):`,
    ...limitedList(
      asArray(structure.files),
      MAX_FILES,
      (file) => `- ${asText(file)}`
    ),
    "",
    "PACKAGE INFORMATION",
    `Name: ${asText(packageInfo.name)}`,
    `Version: ${asText(packageInfo.version)}`,
    `Module type: ${asText(packageInfo.type)}`,
    `Package manager: ${asText(dependencies.packageManager)}`,
    "Scripts:",
    ...Object.entries(asRecord(dependencies.scripts)).map(
      ([name, command]) => `- ${name}: ${asText(command)}`
    ),
    "Runtime dependencies:",
    ...formatDependencies(dependencies.dependencies),
    "Development dependencies:",
    ...formatDependencies(dependencies.devDependencies),
    "",
    "ENTRY-POINT CANDIDATES",
  ];

  const candidates = asArray(entryPoints.entryPoints);

  if (candidates.length === 0) {
    lines.push("No entry-point candidates detected.");
  } else {
    lines.push(
      ...limitedList(candidates, 10, (candidate) => {
        const item = asRecord(candidate);
        return `- ${asText(item.file)} | source: ${asText(item.source)} | confidence: ${asText(item.confidence)}`;
      })
    );
  }

  lines.push(
    "These are static candidates, not confirmed runtime entry points.",
    "",
    "IMPORT RELATIONSHIPS"
  );

  const relationships = asArray(imports.relationships);

  lines.push(
    ...limitedList(relationships, MAX_RELATIONSHIPS, (relationship) => {
      const item = asRecord(relationship);
      const specifier = asText(item.specifier);

      if (specifier.startsWith("node:")) {
        return `- ${asText(item.from)} -> Node.js built-in (not a repository file) | import: ${specifier} | syntax: ${asText(item.syntax)} | classification: built-in`;
      }

      if (item.type === "internal") {
        return `- ${asText(item.from)} -> ${asText(item.to)} | import: ${specifier} | syntax: ${asText(item.syntax)} | classification: internal repository file`;
      }

      return `- ${asText(item.from)} -> External module (not resolved to a repository file) | import: ${specifier} | syntax: ${asText(item.syntax)} | classification: ${asText(item.type)}`;
    })
  );

  lines.push("", "FILE-LEVEL DEPENDENCY GRAPH");

  const graph = asRecord(analysis.dependencyGraph);
  const graphSummary = asRecord(graph.summary);
  const edges = asArray(graph.edges);

  lines.push(
    `Nodes: ${asText(graphSummary.totalNodes)}`,
    `Edges: ${asText(graphSummary.totalEdges)}`,
    `Isolated files: ${asText(graphSummary.isolatedFiles)}`
  );

  lines.push(
    ...limitedList(edges, MAX_RELATIONSHIPS, (edge) => {
      const item = asRecord(edge);
      return `- ${asText(item.from)} -> ${asText(item.to)}`;
    })
  );

  lines.push("", "FILE EXPORTS");

  const exports = asArray(imports.fileExports);

  lines.push(
    ...limitedList(exports, MAX_EXPORTS, (entry) => {
      const item = asRecord(entry);
      const names = asArray(item.exports).map(asText);

      return `- ${asText(item.file)}: ${names.join(", ") || "No exports detected"}`;
    })
  );

  lines.push(
    "",
    "IMPORTANT LIMITATIONS",
    "- This is static analysis; repository code was not executed.",
    "- Entry points are candidates, not guaranteed runtime entry points.",
    "- Import relationships describe detected imports, not necessarily runtime behavior.",
    "- Do not infer relationships that are absent from the evidence.",
    "- Keep package dependencies, file imports, and file graph edges separate."
  );

  const report = lines.join("\n");

  return report.length > MAX_REPORT_LENGTH
    ? report.slice(0, MAX_REPORT_LENGTH) +
        "\n... [REPORT TRUNCATED]"
    : report;
}
