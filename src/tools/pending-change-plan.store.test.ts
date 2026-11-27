import test from "node:test";
import assert from "node:assert/strict";
import {
  createPendingChangePlan,
  getPendingChangePlan,
  deletePendingChangePlan,
} from "./pending-change-plan.store";

const validHash = "a".repeat(64);
const proposedHash = "b".repeat(64);

function createFile(path: string) {
  return {
    path,
    proposedContent: "const value = 2;\n",
    originalHash: validHash,
    proposedHash,
    diff: "-const value = 1;\n+const value = 2;",
    instruction: "Update the value.",
  };
}

test("creates and retrieves a pending multi-file change plan", () => {
  const created = createPendingChangePlan({
    workspace: "demo-project",
    files: [
      createFile("demo-project/src/first.ts"),
      createFile("demo-project/src/second.ts"),
    ],
  });

  assert.equal(created.fileCount, 2);
  assert.ok(created.planId);
  assert.ok(created.expiresAt);

  const plan = getPendingChangePlan(created.planId);

  assert.ok(plan);
  assert.equal(plan.workspace, "demo-project");
  assert.equal(plan.files.length, 2);
  assert.equal(plan.files[0].path, "demo-project/src/first.ts");
});

test("rejects an empty change plan", () => {
  assert.throws(
    () => createPendingChangePlan({ workspace: "demo-project", files: [] }),
    /between 1 and 10 files/
  );
});

test("rejects duplicate paths", () => {
  assert.throws(
    () =>
      createPendingChangePlan({
        workspace: "demo-project",
        files: [
          createFile("demo-project/src/first.ts"),
          createFile("demo-project/src/first.ts"),
        ],
      }),
    /duplicate paths/
  );
});

test("rejects invalid original hashes", () => {
  assert.throws(
    () =>
      createPendingChangePlan({
        workspace: "demo-project",
        files: [
          {
            ...createFile("demo-project/src/first.ts"),
            originalHash: "invalid",
          },
        ],
      }),
    /Invalid content hash/
  );
});

test("rejects proposed files larger than 1 MB", () => {
  assert.throws(
    () =>
      createPendingChangePlan({
        workspace: "demo-project",
        files: [
          {
            ...createFile("demo-project/src/first.ts"),
            proposedContent: "x".repeat(1_000_001),
          },
        ],
      }),
    /exceeds 1 MB/
  );
});

test("returns defensive copies of stored plans", () => {
  const created = createPendingChangePlan({
    workspace: "demo-project",
    files: [createFile("demo-project/src/first.ts")],
  });

  const firstRead = getPendingChangePlan(created.planId);

  assert.ok(firstRead);

  firstRead.files[0].proposedContent = "tampered";

  const secondRead = getPendingChangePlan(created.planId);

  assert.ok(secondRead);
  assert.equal(
    secondRead.files[0].proposedContent,
    "const value = 2;\n"
  );

  deletePendingChangePlan(created.planId);
});

test("deleted plans cannot be retrieved or approved again", () => {
  const created = createPendingChangePlan({
    workspace: "demo-project",
    files: [createFile("demo-project/src/first.ts")],
  });

  assert.ok(getPendingChangePlan(created.planId));

  deletePendingChangePlan(created.planId);

  assert.equal(getPendingChangePlan(created.planId), null);
});
