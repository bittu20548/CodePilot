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
