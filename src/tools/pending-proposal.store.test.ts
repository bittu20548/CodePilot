import test from "node:test";
import assert from "node:assert/strict";
import {
  createPendingProposal,
  getPendingProposal,
  deletePendingProposal,
} from "./pending-proposal.store";

const originalDateNow = Date.now;

function createProposal(path = "src/example.ts") {
  return createPendingProposal({
    path,
    proposedContent: "const value = 2;\n",
    originalHash: "a".repeat(64),
  });
}

test("creates, retrieves, and deletes a pending proposal", () => {
  const created = createProposal();

  const proposal = getPendingProposal(created.proposalId);

  assert.ok(proposal);
  assert.equal(proposal.path, "src/example.ts");

  deletePendingProposal(created.proposalId);

  assert.equal(getPendingProposal(created.proposalId), null);
});

test("retrieval prunes all expired proposals", () => {
  try {
    Date.now = () => 1_000;

    const first = createProposal("src/first.ts");
    const second = createProposal("src/second.ts");

    Date.now = () => 1_000 + 15 * 60 * 1000;

    assert.equal(getPendingProposal(first.proposalId), null);
    assert.equal(getPendingProposal(second.proposalId), null);
  } finally {
    Date.now = originalDateNow;
  }
});

test("creation prunes expired proposals before enforcing capacity", () => {
  try {
    Date.now = () => 1_000;

    const expired = createProposal("src/expired.ts");

    Date.now = () => 1_000 + 15 * 60 * 1000;

    const replacement = createProposal("src/replacement.ts");

    assert.equal(getPendingProposal(expired.proposalId), null);
    assert.ok(getPendingProposal(replacement.proposalId));
  } finally {
    Date.now = originalDateNow;
  }
});

test("evicts the oldest proposal when the store reaches capacity", () => {
  const created: string[] = [];

  try {
    Date.now = () => 1_000;

    for (let index = 0; index < 100; index++) {
      created.push(createProposal(`src/file-${index}.ts`).proposalId);
    }

    Date.now = () => 2_000;

    const newest = createProposal("src/newest.ts");

    assert.equal(getPendingProposal(created[0]), null);
    assert.ok(getPendingProposal(created[99]));
    assert.ok(getPendingProposal(newest.proposalId));
  } finally {
    Date.now = originalDateNow;

    for (const id of created) {
      deletePendingProposal(id);
    }
  }
});
