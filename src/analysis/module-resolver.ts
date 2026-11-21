
import path from "node:path";

const extensions = [
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
];

export function resolveRelativeModule(
  importer: string,
  specifier: string,
  fileSet: Set<string>
): string | null {
  // Only resolve relative imports.
  if (!specifier.startsWith(".")) {
    return null;
  }

  const base = path.posix.normalize(
    path.posix.join(
      path.posix.dirname(importer),
      specifier
    )
  );

  const candidates = [base];

  // Try direct file extensions.
  for (const extension of extensions) {
    candidates.push(base + extension);
  }

  // Try directory index files.
  for (const extension of extensions) {
    candidates.push(
      path.posix.join(base, "index" + extension)
    );
  }

  for (const candidate of candidates) {
    if (fileSet.has(candidate)) {
      return candidate;
    }
  }

  return null;
}
