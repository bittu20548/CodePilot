import test from "node:test";
import assert from "node:assert/strict";

import {
  parseAgentAction,
  validateToolPath,
} from "./agent.utils";

test("parses a valid tool action", () => {
  const result = parseAgentAction(
    JSON.stringify({
      action: "tool",
      tool: "read_file",
      input: { path: "demo-project/math.js" },
    })
  );

  assert.deepEqual(result, {
    action: "tool",
    tool: "read_file",
    input: { path: "demo-project/math.js" },
  });
});

test("parses a final answer", () => {
  const result = parseAgentAction(
    JSON.stringify({
      action: "final",
      answer: "The task is complete.",
    })
  );

  assert.deepEqual(result, {
    action: "final",
    answer: "The task is complete.",
  });
});

test("rejects an unauthorized tool", () => {
  assert.throws(
    () =>
      parseAgentAction(
        JSON.stringify({
          action: "tool",
          tool: "delete_everything",
          input: { path: "demo-project" },
        })
      ),
    /Invalid agent action format/
  );
});

test("parses JSON wrapped in markdown fences", () => {
  const result = parseAgentAction(
    '```json\n{"action":"tool","tool":"list_files","input":{"path":"demo-project"}}\n```'
  );

  assert.equal(result.action, "tool");

  if (result.action === "tool") {
    assert.equal(result.tool, "list_files");
  }
});

test("accepts a path inside the workspace", () => {
  assert.doesNotThrow(() => {
    validateToolPath(
      { path: "demo-project/src/math.js" },
      "demo-project"
    );
  });
});

test("rejects directory traversal outside the workspace", () => {
  assert.throws(
    () => {
      validateToolPath(
        { path: "demo-project/../../outside.js" },
        "demo-project"
      );
    },
    /must remain inside the selected workspace/
  );
});

test("rejects absolute paths", () => {
  assert.throws(
    () => validateToolPath({ path: "/etc/passwd" }, "demo-project"),
    /must remain inside the selected workspace/
  );
});

test("rejects Windows-style directory traversal", () => {
  assert.throws(
    () =>
      validateToolPath(
        { path: "demo-project\\..\\..\\outside.js" },
        "demo-project"
      ),
    /must remain inside the selected workspace/
  );
});

test("rejects missing paths", () => {
  assert.throws(
    () => validateToolPath({}, "demo-project"),
    /Tool requires a valid path/
  );
});

test("accepts the workspace root", () => {
  assert.doesNotThrow(() =>
    validateToolPath({ path: "demo-project" }, "demo-project")
  );
});
