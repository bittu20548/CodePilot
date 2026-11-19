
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

interface ParserState {
  curly: number;
  square: number;
  round: number;
  quote: string | null;
  escaped: boolean;
  blockComment: boolean;
}

const DEFAULT_MAX_LINES = 40;
const DEFAULT_OVERLAP_LINES = 5;

// Recognize common top-level JavaScript and TypeScript declarations.
const DECLARATION_PATTERNS = [
  /^\s*(?:(?:export|default|async|declare)\s+)*(?:function\s*\*?\s+\w+|function\s*\()/,

  /^\s*(?:(?:export|default|declare|abstract)\s+)*class\s+\w+/,

  /^\s*(?:(?:export|declare)\s+)*(?:const|let|var)\s+/,

  /^\s*(?:(?:export|declare)\s+)*(?:interface|type|enum|namespace)\s+\w+/,

  /^\s*import\s+/,

  /^\s*export\s+(?:\{|\*|type\s+)/,
];

function detectDeclaration(
  line: string
): boolean {
  return DECLARATION_PATTERNS.some(
    (pattern) => pattern.test(line)
  );
}

function detectChunkType(
  content: string
): CodeChunk["type"] {
  const lines = content.split(/\r?\n/);

  for (const line of lines) {
    if (/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\b/.test(line)) {
      return "function";
    }

    if (/^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\b/.test(line)) {
      return "class";
    }
  }

  return "block";
}

// Tracks braces while ignoring strings and comments.
function updateParserState(
  line: string,
  state: ParserState
): void {
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    const next = line[i + 1];

    if (state.blockComment) {
      if (char === "*" && next === "/") {
        state.blockComment = false;
        i++;
      }

      continue;
    }

    if (state.quote !== null) {
      if (state.escaped) {
        state.escaped = false;
        continue;
      }

      if (char === "\\") {
        state.escaped = true;
        continue;
      }

      if (char === state.quote) {
        state.quote = null;
      }

      continue;
    }

    if (char === "/" && next === "/") {
      break;
    }

    if (char === "/" && next === "*") {
      state.blockComment = true;
      i++;
      continue;
    }

    if (
      char === "'" ||
      char === '"' ||
      char === "`"
    ) {
      state.quote = char;
      continue;
    }

    if (char === "{") state.curly++;
    if (char === "}") state.curly--;

    if (char === "[") state.square++;
    if (char === "]") state.square--;

    if (char === "(") state.round++;
    if (char === ")") state.round--;
  }
}

function isTopLevel(state: ParserState): boolean {
  return (
    state.curly === 0 &&
    state.square === 0 &&
    state.round === 0 &&
    state.quote === null &&
    !state.blockComment
  );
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
    const end = Math.min(
      offset + maxLines,
      lines.length
    );

    result.push({
      startLine: block.startLine + offset,
      endLine: block.startLine + end - 1,
      type: "block",
      content: lines.slice(offset, end).join("\n"),
    });

    if (end === lines.length) {
      break;
    }

    offset = end - overlapLines;
  }

  return result;
}

function findBlocks(source: string): CodeBlock[] {
  const lines = source.split(/\r?\n/);

  const blocks: CodeBlock[] = [];

  const state: ParserState = {
    curly: 0,
    square: 0,
    round: 0,
    quote: null,
    escaped: false,
    blockComment: false,
  };

  let currentStart = 0;

  function saveBlock(endExclusive: number): void {
    let start = currentStart;
    let end = endExclusive;

    // Ignore empty lines at chunk boundaries.
    while (start < end && !lines[start].trim()) {
      start++;
    }

    while (end > start && !lines[end - 1].trim()) {
      end--;
    }

    if (start >= end) {
      return;
    }

    const content = lines
      .slice(start, end)
      .join("\n");

    blocks.push({
      startLine: start + 1,
      endLine: end,
      type: detectChunkType(content),
      content,
    });
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Start a new chunk only at a top-level declaration.
    if (
      isTopLevel(state) &&
      detectDeclaration(line) &&
      i > currentStart
    ) {
      saveBlock(i);
      currentStart = i;
    }

    updateParserState(line, state);
  }

  // Preserve everything remaining in the file.
  saveBlock(lines.length);

  return blocks;
}

export function chunkCode(
  source: string,
  filePath: string,
  options: ChunkOptions = {}
): CodeChunk[] {
  const maxLines =
    options.maxLines ?? DEFAULT_MAX_LINES;

  const overlapLines =
    options.overlapLines ?? DEFAULT_OVERLAP_LINES;

  if (
    !Number.isInteger(maxLines) ||
    maxLines < 1 ||
    !Number.isInteger(overlapLines) ||
    overlapLines < 0 ||
    overlapLines >= maxLines
  ) {
    throw new Error("Invalid chunking options");
  }

  if (!source.trim()) {
    return [];
  }

  const blocks = findBlocks(source);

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
