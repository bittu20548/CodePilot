const MAX_INSPECTION_FILES = 3;

const SOURCE_FILE_PATTERN =
  /(?:^|[\s"'`])((?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+\.(?:js|jsx|ts|tsx|mjs|cjs|py|java|go|rs|php))\b/gi;

export function extractInspectionFilePaths(
  message: string
): string[] {
  const matches = [...message.matchAll(SOURCE_FILE_PATTERN)];

  const paths = matches
    .map((match) => match[1])
    .filter((path): path is string => typeof path === "string")
    .filter(
      (path) =>
        !path.startsWith("/") &&
        !path.split("/").includes("..")
    );

  return [...new Set(paths)].slice(0, MAX_INSPECTION_FILES);
}

const MAX_EVIDENCE_ITEMS = 30;

export interface SourceEvidence {
  imports: string[];
  declarations: string[];
  constants: string[];
  operations: string[];
}

export function extractSourceEvidence(
  source: string
): SourceEvidence {
  const imports = [
    ...source.matchAll(
      /^\s*import\s+(?:type\s+)?[\s\S]*?\sfrom\s*["']([^"']+)["'];?/gm
    ),
  ]
    .map((match) => match[1])
    .filter((value): value is string => typeof value === "string");

  const declarations = [
    ...source.matchAll(
      /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/gm
    ),
  ]
    .map((match) => match[1])
    .filter((value): value is string => typeof value === "string");

  const constants = [
    ...source.matchAll(
      /^\s*(?:export\s+)?const\s+([A-Z][A-Z0-9_]*)\s*=/gm
    ),
  ]
    .map((match) => match[1])
    .filter((value): value is string => typeof value === "string");

  const operations = [
    ...source.matchAll(
      /\b((?:[A-Za-z_$][\w$]*\.)*[A-Za-z_$][\w$]*)\s*\(([^()\n]*)\)/g
    ),
  ]
    .map((match) => {
      const name = match[1];
      const args = match[2]?.trim();

      if (typeof name !== "string" || typeof args !== "string") {
        return null;
      }

      const precedingSource = source.slice(
        Math.max(0, (match.index ?? 0) - 20),
        match.index
      );

      if (/function\s+$/.test(precedingSource)) {
        return null;
      }

      return `${name}(${args})`;
    })
    .filter((value): value is string => value !== null);

  return {
    imports: [...new Set(imports)].slice(0, MAX_EVIDENCE_ITEMS),
    declarations: [...new Set(declarations)].slice(0, MAX_EVIDENCE_ITEMS),
    constants: [...new Set(constants)].slice(0, MAX_EVIDENCE_ITEMS),
    operations: [...new Set(operations)].slice(0, MAX_EVIDENCE_ITEMS),
  };
}

export function allocateInspectionContent(
  contents: string[],
  maxCharacters: number
): string[] {
  if (!Number.isInteger(maxCharacters) || maxCharacters < 0) {
    throw new Error("maxCharacters must be a non-negative integer");
  }

  const totalCharacters = contents.reduce(
    (total, content) => total + content.length,
    0
  );

  if (totalCharacters <= maxCharacters) {
    return [...contents];
  }

  if (maxCharacters === 0 || totalCharacters === 0) {
    return contents.map(() => "");
  }

  const allocations = contents.map((content) =>
    Math.floor((content.length * maxCharacters) / totalCharacters)
  );

  let remaining =
    maxCharacters -
    allocations.reduce((total, allocation) => total + allocation, 0);

  for (let index = 0; index < contents.length && remaining > 0; index++) {
    if (allocations[index] < contents[index].length) {
      allocations[index]++;
      remaining--;
    }
  }

  return contents.map((content, index) =>
    content.slice(0, allocations[index])
  );
}

export interface FileAnalysisEvidence {
  path: string;
  characters: number;
  truncated: boolean;
  imports: string[];
  declarations: string[];
  constants: string[];
  operations: string[];
}

export function formatFileAnalysisEvidence(
  files: FileAnalysisEvidence[]
): string {
  return files
    .map((file) => {
      return [
        `FILE: ${file.path}`,
        `SOURCE CHARACTERS: ${file.characters}`,
        `TRUNCATED: ${file.truncated ? "YES" : "NO"}`,
        `IMPORTS: ${file.imports.join(", ") || "None detected"}`,
        `DECLARATIONS: ${file.declarations.join(", ") || "None detected"}`,
        `CONSTANTS: ${file.constants.join(", ") || "None detected"}`,
        `OPERATIONS: ${file.operations.join("; ") || "None detected"}`,
      ].join("\n");
    })
    .join("\n\n");
}
