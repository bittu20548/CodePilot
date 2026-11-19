
import path from "node:path";
import { readWorkspaceFile } from "../security/workspace";

const ALLOWED_EXTENSIONS = new Set([
  ".js", ".jsx", ".mjs", ".cjs",
  ".ts", ".tsx", ".mts", ".cts",
  ".py", ".java", ".go", ".rs",
  ".php", ".json", ".md",
  ".html", ".css"
]);

const IGNORED_FILES = new Set([
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml"
]);

const STOP_WORDS = new Set([
  "the", "is", "are", "was", "were",
  "a", "an", "and", "or", "of", "to",
  "in", "on", "for", "with", "how",
  "what", "where", "when", "why",
  "this", "that", "it", "does", "do",
  "explain", "show", "tell", "me"
]);

const MAX_SCAN_FILES = 100;
const MAX_SCAN_CHARS = 500_000;
const MAX_FILE_SCAN_CHARS = 20_000;

const MAX_SELECTED_FILES = 6;
const MAX_FILE_CONTEXT_CHARS = 3_000;
const MAX_TOTAL_CONTEXT_CHARS = 18_000;

interface RetrievedFile {
  file: string;
  score: number;
  content: string;
}

interface RetrievalResult {
  files: RetrievedFile[];
  sourceCode: string;
  scannedFiles: number;
  matchedFiles: number;
  sourceCharacters: number;
}

function tokenize(text: string): string[] {
  return text
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(
      (word) =>
        word.length > 1 &&
        !STOP_WORDS.has(word)
    );
}

function countOccurrences(
  text: string,
  term: string
): number {
  return text.split(term).length - 1;
}

function calculateScore(
  query: string,
  file: string,
  content: string
): number {
  const queryTerms = [...new Set(tokenize(query))];

  const normalizedContent = content.toLowerCase();
  const normalizedFile = file.toLowerCase();

  let score = 0;

  for (const term of queryTerms) {
    // Filename matches are more important.
    if (normalizedFile.includes(term)) {
      score += 5;
    }

    // Count keyword occurrences in source code.
    const occurrences = countOccurrences(
      normalizedContent,
      term
    );

    score += Math.min(occurrences, 4) * 2;
  }

  // Give extra relevance to exact phrase matches.
  const normalizedQuery = query.toLowerCase().trim();

  if (
    normalizedQuery.length > 2 &&
    normalizedContent.includes(normalizedQuery)
  ) {
    score += 8;
  }

  return score;
}

export async function retrieveRelevantFiles(
  workspace: string,
  files: string[],
  query: string
): Promise<RetrievalResult> {
  const candidates = files
    .filter((file) => {
      const extension = path.extname(file).toLowerCase();
      const filename = path.basename(file).toLowerCase();

      return (
        ALLOWED_EXTENSIONS.has(extension) &&
        !IGNORED_FILES.has(filename) &&
        !file.split(/[\\/]+/).some((part) =>
          [
            "node_modules",
            ".git",
            "dist",
            "build",
            "coverage",
            ".next"
          ].includes(part)
        )
      );
    })
    .slice(0, MAX_SCAN_FILES);

  const rankedFiles: RetrievedFile[] = [];

  let scannedFiles = 0;
  let scannedCharacters = 0;

  // Inspect candidate files to calculate relevance.
  for (const file of candidates) {
    if (scannedCharacters >= MAX_SCAN_CHARS) {
      break;
    }

    try {
      const content = await readWorkspaceFile(
        `${workspace}/${file}`
      );

      const scanContent = content.slice(
        0,
        Math.min(
          MAX_FILE_SCAN_CHARS,
          MAX_SCAN_CHARS - scannedCharacters
        )
      );

      scannedFiles++;
      scannedCharacters += scanContent.length;

      const score = calculateScore(
        query,
        file,
        scanContent
      );

      if (score > 0) {
        rankedFiles.push({
          file,
          score,
          content: scanContent
        });
      }
    } catch {
      // Ignore files that cannot be read.
    }
  }

  // Highest relevance first.
  rankedFiles.sort((a, b) => b.score - a.score);

  const selectedFiles: RetrievedFile[] = [];
  let remainingChars = MAX_TOTAL_CONTEXT_CHARS;

  for (const file of rankedFiles) {
    if (selectedFiles.length >= MAX_SELECTED_FILES) {
      break;
    }

    if (remainingChars <= 0) {
      break;
    }

    const excerpt = file.content.slice(
      0,
      Math.min(
        MAX_FILE_CONTEXT_CHARS,
        remainingChars
      )
    );

    selectedFiles.push({
      file: file.file,
      score: file.score,
      content: excerpt
    });

    remainingChars -= excerpt.length;
  }

  const sourceCode = selectedFiles
    .map(
      (file) =>
        `FILE: ${file.file}\n${file.content}`
    )
    .join("\n\n---\n\n");

  return {
    files: selectedFiles.map(({ file, score }) => ({
      file,
      score,
      content: ""
    })),
    sourceCode,
    scannedFiles,
    matchedFiles: rankedFiles.length,
    sourceCharacters:
      MAX_TOTAL_CONTEXT_CHARS - remainingChars
  };
}
