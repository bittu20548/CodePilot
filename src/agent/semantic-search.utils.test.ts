import test from "node:test";
import assert from "node:assert/strict";

import {
  inspectSemanticSearchResult,
} from "./semantic-search.utils";

test("detects relevant semantic search results", () => {
  const result = inspectSemanticSearchResult({
    results: [
      {
        filePath: "math.js",
        content: "function add(a, b) { return a + b; }",
        score: 0.65,
      },
    ],
  });

  assert.equal(result.hasRelevantResults, true);
  assert.equal(result.results.length, 1);
});

test("rejects empty semantic search results", () => {
  const result = inspectSemanticSearchResult({
    results: [],
  });

  assert.equal(result.hasRelevantResults, false);
  assert.equal(result.results.length, 0);
});

test("parses JSON string results", () => {
  const result = inspectSemanticSearchResult(
    JSON.stringify({ results: [{ filePath: "math.js" }] })
  );

  assert.equal(result.hasRelevantResults, true);
  assert.equal(result.results.length, 1);
});

test("rejects malformed JSON", () => {
  const result = inspectSemanticSearchResult("{invalid json");

  assert.equal(result.hasRelevantResults, false);
  assert.equal(result.results.length, 0);
});

test("rejects missing results property", () => {
  const result = inspectSemanticSearchResult({
    workspace: "demo-project",
  });

  assert.equal(result.hasRelevantResults, false);
});

test("rejects non-array results", () => {
  const result = inspectSemanticSearchResult({
    results: "not-an-array",
  });

  assert.equal(result.hasRelevantResults, false);
});
