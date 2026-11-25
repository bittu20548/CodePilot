import test from "node:test";
import assert from "node:assert/strict";

import { extractInspectionFilePaths } from "./file-inspection.utils";

test("extracts explicitly mentioned source file paths", () => {
  const message =
    "Inspect src/services/docker-execution.service.ts and src/tools/run-tests.tool.ts";

  assert.deepEqual(extractInspectionFilePaths(message), [
    "src/services/docker-execution.service.ts",
    "src/tools/run-tests.tool.ts",
  ]);
});

test("removes duplicate file paths", () => {
  const message =
    "Inspect src/index.ts and compare it with src/index.ts";

  assert.deepEqual(extractInspectionFilePaths(message), [
    "src/index.ts",
  ]);
});

test("limits inspection to three files", () => {
  const message =
    "Inspect a.ts b.ts c.ts d.ts";

  assert.deepEqual(extractInspectionFilePaths(message), [
    "a.ts",
    "b.ts",
    "c.ts",
  ]);
});

test("rejects absolute and traversal paths", () => {
  const message =
    "Inspect /etc/passwd, ../secret.ts and src/safe.ts";

  assert.deepEqual(extractInspectionFilePaths(message), [
    "src/safe.ts",
  ]);
});

test("returns an empty array when no source files are mentioned", () => {
  assert.deepEqual(
    extractInspectionFilePaths("Explain how the Docker sandbox works."),
    []
  );
});

import { extractSourceEvidence } from "./file-inspection.utils";

test("extracts imports, declarations, and uppercase constants", () => {
  const source = `
import { readFile } from "node:fs/promises";
import type { Options } from "./types";

export async function executeTask() {}
class TaskRunner {}
interface TaskOptions {}
type TaskResult = string;
const DEFAULT_TIMEOUT_MS = 60000;
export const MAX_FILES = 100;
`;

  assert.deepEqual(extractSourceEvidence(source), {
    imports: ["node:fs/promises", "./types"],
    declarations: [
      "executeTask",
      "TaskRunner",
      "TaskOptions",
      "TaskResult",
    ],
    constants: ["DEFAULT_TIMEOUT_MS", "MAX_FILES"],
    operations: [],
  });
});

test("removes duplicate evidence and limits each category", () => {
  const source = Array.from(
    { length: 35 },
    (_, index) => `export function task${index}() {}`
  ).join("\n");

  const evidence = extractSourceEvidence(source);

  assert.equal(evidence.declarations.length, 30);
  assert.equal(evidence.declarations[0], "task0");
  assert.equal(evidence.declarations[29], "task29");
});

import { allocateInspectionContent } from "./file-inspection.utils";

test("preserves every file when combined content fits the limit", () => {
  const contents = ["a".repeat(8447), "b".repeat(3897), "c".repeat(2732)];

  const allocated = allocateInspectionContent(contents, 18000);

  assert.deepEqual(allocated, contents);
});

test("distributes an exceeded character budget proportionally", () => {
  const contents = ["a".repeat(800), "b".repeat(200)];

  const allocated = allocateInspectionContent(contents, 500);

  assert.deepEqual(
    allocated.map((content) => content.length),
    [400, 100]
  );
  assert.equal(
    allocated.reduce((total, content) => total + content.length, 0),
    500
  );
});

test("handles a zero character budget", () => {
  assert.deepEqual(
    allocateInspectionContent(["first", "second"], 0),
    ["", ""]
  );
});

test("rejects an invalid character budget", () => {
  assert.throws(
    () => allocateInspectionContent(["source"], -1),
    /non-negative integer/
  );
});

import { formatFileAnalysisEvidence } from "./file-inspection.utils";

test("formats evidence separately for each inspected file", () => {
  const result = formatFileAnalysisEvidence([
    {
      path: "src/docker.ts",
      characters: 1200,
      truncated: false,
      imports: ["node:fs", "node:path"],
      declarations: ["executeDocker"],
      constants: ["DEFAULT_TIMEOUT"],
      operations: ["executeDocker()"],
    },
    {
      path: "src/sandbox.ts",
      characters: 800,
      truncated: true,
      imports: ["node:fs/promises"],
      declarations: ["createSnapshot"],
      constants: [],
      operations: [],
    },
  ]);

  assert.match(result, /FILE: src\/docker.ts/);
  assert.match(result, /FILE: src\/sandbox.ts/);
  assert.match(result, /TRUNCATED: YES/);
  assert.match(result, /DEFAULT_TIMEOUT/);
  assert.match(result, /createSnapshot/);
  assert.match(result, /OPERATIONS: executeDocker\(\)/);
});

test("formats empty evidence without inventing declarations", () => {
  const result = formatFileAnalysisEvidence([
    {
      path: "src/empty.ts",
      characters: 0,
      truncated: false,
      imports: [],
      declarations: [],
      constants: [],
      operations: [],
    },
  ]);

  assert.match(result, /IMPORTS: None detected/);
  assert.match(result, /DECLARATIONS: None detected/);
  assert.match(result, /CONSTANTS: None detected/);
  assert.match(result, /OPERATIONS: None detected/);
});

test("extracts important source operations", () => {
  const source = `
const packageJson = await fs.readFile("package.json", "utf8");
const parsed = JSON.parse(packageJson);
const snapshot = await createSandboxWorkspace(projectPath);
const result = await executeInDockerSandbox(snapshot.path);
await snapshot.cleanup();
`;

  const evidence = extractSourceEvidence(source);

  assert.deepEqual(evidence.operations, [
    'fs.readFile("package.json", "utf8")',
    "JSON.parse(packageJson)",
    "createSandboxWorkspace(projectPath)",
    "executeInDockerSandbox(snapshot.path)",
    "snapshot.cleanup()",
  ]);
});
