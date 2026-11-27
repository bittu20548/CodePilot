import test from "node:test";
import assert from "node:assert/strict";

import {
  formatRepositoryAnalysisEvidence,
} from "./repository-analysis.utils";

test("formats repository analysis as structured evidence", () => {
  const result = formatRepositoryAnalysisEvidence({
    project: "demo-project",
    status: "completed",
    summary: {
      totalFiles: 3,
      totalDirectories: 1,
      totalDependencies: 0,
      entryPointCandidates: 1,
      importRelationships: 2,
    },
    analysis: {
      structure: {
        status: "completed",
        data: {
          projectType: "Node.js",
          files: ["index.js", "user.js", "math.js"],
        },
      },
      dependencies: {
        status: "completed",
        data: {
          package: {
            name: "demo-project",
            version: "1.0.0",
            type: "commonjs",
          },
          packageManager: "npm",
          scripts: { test: "node --test" },
          dependencies: {},
          devDependencies: {},
        },
      },
      entryPoints: {
        status: "completed",
        data: {
          entryPoints: [
            {
              file: "index.js",
              source: "conventional filename",
              confidence: "medium",
            },
          ],
        },
      },
      importsExports: {
        status: "completed",
        data: {
          relationships: [
            {
              from: "index.js",
              to: "user.js",
              specifier: "./user",
              syntax: "require",
              type: "internal",
            },
          ],
          fileExports: [
            { file: "user.js", exports: ["getAllUsers"] },
          ],
        },
      },
      dependencyGraph: {
        summary: {
          totalNodes: 2,
          totalEdges: 1,
          isolatedFiles: 0,
        },
        edges: [
          { from: "index.js", to: "user.js" },
        ],
      },
    },
  });

  assert.match(result, /Overall status: completed/);
  assert.match(result, /index\.js/);
  assert.match(result, /confidence: medium/);
  assert.match(result, /index\.js -> user\.js/);
  assert.match(result, /getAllUsers/);
  assert.match(result, /Keep package dependencies, file imports/);
});

test("does not invent entry points or dependency relationships", () => {
  const result = formatRepositoryAnalysisEvidence({
    project: "empty-project",
    status: "partial",
    summary: {},
    analysis: {
      structure: { status: "failed" },
      dependencies: { status: "failed" },
      entryPoints: {
        status: "completed",
        data: { entryPoints: [] },
      },
      importsExports: {
        status: "completed",
        data: { relationships: [], fileExports: [] },
      },
      dependencyGraph: {
        summary: {},
        edges: [],
      },
    },
  });

  assert.match(result, /Overall status: partial/);
  assert.match(result, /No entry-point candidates detected/);
  assert.doesNotMatch(result, /index\.js -> user\.js/);
});

test("limits the report length", () => {
  const files = Array.from(
    { length: 1000 },
    (_, index) => `${"very-long-file-name-".repeat(20)}${index}.js`
  );

  const result = formatRepositoryAnalysisEvidence({
    project: "large-project",
    status: "completed",
    summary: {},
    analysis: {
      structure: {
        status: "completed",
        data: { files },
      },
    },
  });

  assert.ok(result.length <= 9023);
  assert.match(result, /\[REPORT TRUNCATED\]/);
});

test("identifies Node.js built-in imports separately from repository files", () => {
  const result = formatRepositoryAnalysisEvidence({
    analysis: {
      importsExports: {
        status: "completed",
        data: {
          relationships: [
            {
              from: "tests/math.test.js",
              to: null,
              specifier: "node:test",
              syntax: "require",
              type: "external",
            },
            {
              from: "tests/math.test.js",
              to: null,
              specifier: "node:assert/strict",
              syntax: "require",
              type: "external",
            },
            {
              from: "index.js",
              to: "user.js",
              specifier: "./user",
              syntax: "require",
              type: "internal",
            },
          ],
          fileExports: [],
        },
      },
    },
  });

  assert.ok(result.includes("node:test"));
  assert.ok(result.includes("node:assert/strict"));
  assert.ok(result.includes("Node.js built-in (not a repository file)"));
  assert.ok(result.includes("index.js -> user.js"));
  assert.ok(result.includes("classification: internal repository file"));
});
