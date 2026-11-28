import test from "node:test";
import assert from "node:assert/strict";

import {
  isCodeChangeRequest,
  requiresSourceInspection,
  requiresRepositoryAnalysis,
} from "./request-intent.utils";

test("classifies an explanation request as source inspection", () => {
  const message = "Explain how this implementation works.";

  assert.equal(isCodeChangeRequest(message), false);
  assert.equal(requiresSourceInspection(message), true);
});

test("does not treat a negative modification instruction as an edit", () => {
  const message = "Inspect this file. Do not modify it.";

  assert.equal(isCodeChangeRequest(message), false);
  assert.equal(requiresSourceInspection(message), true);
});

test("classifies an explicit modification request as an edit", () => {
  const message = "Modify this function to fix the bug.";

  assert.equal(isCodeChangeRequest(message), true);
  assert.equal(requiresSourceInspection(message), false);
});

test("does not treat a suggestion for a fix as an edit request", () => {
  const message = "Explain the bug and suggest a fix.";

  assert.equal(isCodeChangeRequest(message), false);
  assert.equal(requiresSourceInspection(message), true);
});

test("does not treat how-to-fix questions as edit requests", () => {
  const message = "Explain how to fix this bug.";

  assert.equal(isCodeChangeRequest(message), false);
  assert.equal(requiresSourceInspection(message), true);
});

test("classifies an explicit add request as an edit", () => {
  const message = "Add input validation to this function.";

  assert.equal(isCodeChangeRequest(message), true);
});

test("routes repository architecture questions to the autonomous agent", () => {
  const message =
    "Analyze the architecture of this repository. Explain its dependencies and entry points.";

  assert.equal(isCodeChangeRequest(message), false);
  assert.equal(requiresSourceInspection(message), false);
});

test("routes general codebase analysis to the autonomous agent", () => {
  assert.equal(
    requiresSourceInspection("Review this codebase and explain its structure."),
    false
  );
});

test("keeps specific implementation explanations in source inspection", () => {
  assert.equal(
    requiresSourceInspection("Explain how this implementation works."),
    true
  );
});


test("detects explicit repository architecture analysis", () => {
  assert.equal(
    requiresRepositoryAnalysis(
      "Analyze the architecture of this repository. Explain its dependencies and entry points."
    ),
    true
  );
});

test("detects general codebase structure analysis", () => {
  assert.equal(
    requiresRepositoryAnalysis(
      "Review this codebase and explain its structure."
    ),
    true
  );
});

test("does not classify a specific implementation explanation as repository analysis", () => {
  assert.equal(
    requiresRepositoryAnalysis("Explain how this implementation works."),
    false
  );
});

test("does not classify explicit code changes as repository analysis", () => {
  assert.equal(
    requiresRepositoryAnalysis(
      "Modify the repository architecture and update its dependencies."
    ),
    false
  );
});

test("recognizes a requested change with a restriction on other files", () => {
  const message =
    "Add an exported subtract function to src/math.ts. Do not modify any other file.";

  assert.equal(isCodeChangeRequest(message), true);
  assert.equal(requiresSourceInspection(message), false);
});
