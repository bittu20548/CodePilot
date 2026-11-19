
export interface CodeChunk {
  id: string;
  filePath: string;
  startLine: number;
  endLine: number;
  content: string;
  type: "function" | "class" | "block";
}

interface ChunkOptions {
  maxLines?: number;
  overlapLines?: number;
}

interface CodeBlock {
  startLine: number;
  endLine: number;
  type: CodeChunk["type"];
  content: string;
}

const DEFAULT_MAX_LINES = 40;
const DEFAULT_OVERLAP_LINES = 5;

// Detect common JavaScript and TypeScript declarations.
const BLOCK_PATTERNS = [
  {
    type: "class" as const,
    regex: /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+\w+/,
  },
  {
    type: "function" as const,
    regex: /^\s*(?:(?:export|default|async)\s+)*(?:function\s*\*?\s+\w+|(?:const|let|var)\s+\w+\s*=\s*(?:async\s*)?(?:function|\([^)]*\)\s*=>|\w+\s*=>))/,
  },
];

function detectBlockType(
  line: string
): CodeChunk["type"] | null {
  for (const pattern of BLOCK_PATTERNS) {
    if (pattern.regex.test(line)) {
      return pattern.type;
    }
  }

  return null;
}

function countBraces(line: string): number {
  let count = 0;
  let quote: string | null = null;
  let escaped = false;

  for (const char of line) {
    if (escaped) {
      escaped = false;
      continue;
    }

    if (char === "\\" && quote) {
      escaped = true;
      continue;
    }

    if (quote) {
      if (char === quote) {
        quote = null;
      }
      continue;
    }

    if (
      char === '"' ||
      char === "'" ||
      char === "`"
    ) {
      quote = char;
      continue;
    }

    if (char === "{") count++;
    if (char === "}") count--;
  }

  return count;
}

function findBlocks(source: string): CodeBlock[] {
  const lines = source.split(/\r?\n/);
  const blocks: CodeBlock[] = [];

  let current:
    | {
        startLine: number;
        type: CodeChunk["type"];
        braceDepth: number;
      }
    | undefined;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (!current) {
      const type = detectBlockType(line);

      if (!type) continue;

      current = {
        startLine: i + 1,
        type,
        braceDepth: countBraces(line),
      };
    } else {
      current.braceDepth += countBraces(line);
    }

    if (current && current.braceDepth <= 0) {
      const start = current.startLine - 1;

      blocks.push({
        startLine: current.startLine,
        endLine: i + 1,
        type: current.type,
        content: lines.slice(start, i + 1).join("\n"),
      });

      current = undefined;
    }
  }

  // Keep unfinished declarations rather than silently dropping them.
  if (current) {
    blocks.push({
      startLine: current.startLine,
      endLine: lines.length,
      type: current.type,
      content: lines.slice(current.startLine - 1).join("\n"),
    });
  }

  return blocks;
}

function splitLargeBlock(
  block: CodeBlock,
  maxLines: number,
  overlapLines: number
): CodeBlock[] {
  const lines = block.content.split(/\r?\n/);

  if (lines.length <= maxLines) {
    return [block];
  }

  const result: CodeBlock[] = [];
  let offset = 0;

  while (offset < lines.length) {
    const end = Math.min(offset + maxLines, lines.length);

    result.push({
      startLine: block.startLine + offset,
      endLine: block.startLine + end - 1,
      type: "block",
      content: lines.slice(offset, end).join("\n"),
    });

    if (end === lines.length) break;

    offset = Math.max(end - overlapLines, offset + 1);
  }

  return result;
}

export function chunkCode(
  source: string,
  filePath: string,
  options: ChunkOptions = {}
): CodeChunk[] {
  const maxLines = options.maxLines ?? DEFAULT_MAX_LINES;
  const overlapLines = options.overlapLines ?? DEFAULT_OVERLAP_LINES;

  if (
    !Number.isInteger(maxLines) ||
    maxLines < 1 ||
    !Number.isInteger(overlapLines) ||
    overlapLines < 0 ||
    overlapLines >= maxLines
  ) {
    throw new Error("Invalid chunking options");
  }

  if (!source.trim()) return [];

  const blocks = findBlocks(source);

  // If no recognizable declaration exists, use line-based chunks.
  if (blocks.length === 0) {
    const lines = source.split(/\r?\n/);

    return splitLargeBlock(
      {
        startLine: 1,
        endLine: lines.length,
        type: "block",
        content: source,
      },
      maxLines,
      overlapLines
    ).map((block, index) => ({
      id: `${filePath}:${block.startLine}-${block.endLine}:${index}`,
      filePath,
      startLine: block.startLine,
      endLine: block.endLine,
      content: block.content,
      type: block.type,
    }));
  }

  const chunks: CodeChunk[] = [];

  for (const block of blocks) {
    const parts = splitLargeBlock(
      block,
      maxLines,
      overlapLines
    );

    for (const part of parts) {
      chunks.push({
        id: `${filePath}:${part.startLine}-${part.endLine}:${chunks.length}`,
        filePath,
        startLine: part.startLine,
        endLine: part.endLine,
        content: part.content,
        type: part.type,
      });
    }
  }

  return chunks;
}
