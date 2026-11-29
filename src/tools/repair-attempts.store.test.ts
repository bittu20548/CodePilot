import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRepairAttemptsStore } from "./repair-attempts.store";

function withTemporaryStore(
  run: (directory: string, storePath: string) => void
): void {
  const directory = mkdtempSync(
    join(tmpdir(), "codepilot-repair-store-")
  );

  const storePath = join(directory, "repair-attempts.json");

  try {
    run(directory, storePath);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("persists repair attempts and reloads them", () => {
  withTemporaryStore((_directory, storePath) => {
    const store = createRepairAttemptsStore(storePath);

    store.setRepairAttempts("project-a", 2);

    const reloaded = createRepairAttemptsStore(storePath);

    assert.equal(reloaded.getRepairAttempts("project-a"), 2);
    assert.deepEqual(
      JSON.parse(readFileSync(storePath, "utf8")),
      { "project-a": 2 }
    );
  });
});

test("persists repair counter resets", () => {
  withTemporaryStore((_directory, storePath) => {
    const store = createRepairAttemptsStore(storePath);

    store.setRepairAttempts("project-a", 2);
    store.resetRepairAttempts("project-a");

    const reloaded = createRepairAttemptsStore(storePath);

    assert.equal(reloaded.getRepairAttempts("project-a"), 0);
    assert.deepEqual(
      JSON.parse(readFileSync(storePath, "utf8")),
      {}
    );
  });
});

test("does not update memory when persistence fails", () => {
  withTemporaryStore((_directory, storePath) => {
    const store = createRepairAttemptsStore(storePath);

    // Make the destination a directory so atomic rename fails.
    mkdirSync(storePath);

    assert.throws(() => {
      store.setRepairAttempts("project-a", 1);
    });

    assert.equal(store.getRepairAttempts("project-a"), 0);
  });
});

test("cleans temporary files after persistence failure", () => {
  withTemporaryStore((directory, storePath) => {
    const store = createRepairAttemptsStore(storePath);
    mkdirSync(storePath);

    assert.throws(() => {
      store.setRepairAttempts("project-a", 1);
    });

    const leftovers = readdirSync(directory).filter(
      (name) => name.endsWith(".tmp")
    );

    assert.deepEqual(leftovers, []);
  });
});

test("rejects invalid repair attempt counts", () => {
  withTemporaryStore((_directory, storePath) => {
    const store = createRepairAttemptsStore(storePath);

    for (const count of [-1, 1.5, Number.NaN, Infinity]) {
      assert.throws(
        () => store.setRepairAttempts("project-a", count),
        /non-negative safe integer/
      );
    }

    assert.equal(store.getRepairAttempts("project-a"), 0);
  });
});

test("rejects malformed persisted JSON without silently resetting it", () => {
  withTemporaryStore((_directory, storePath) => {
    const { writeFileSync } = require("node:fs") as typeof import("node:fs");

    writeFileSync(storePath, "{invalid json", "utf8");

    assert.throws(
      () => createRepairAttemptsStore(storePath),
      /invalid JSON/
    );

    assert.equal(
      readFileSync(storePath, "utf8"),
      "{invalid json"
    );
  });
});

test("rejects invalid persisted counter values", () => {
  withTemporaryStore((_directory, storePath) => {
    const { writeFileSync } = require("node:fs") as typeof import("node:fs");

    writeFileSync(
      storePath,
      JSON.stringify({ "project-a": -1 }),
      "utf8"
    );

    assert.throws(
      () => createRepairAttemptsStore(storePath),
      /Invalid repair attempt count/
    );
  });
});
