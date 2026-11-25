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
