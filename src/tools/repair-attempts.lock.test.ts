import test from "node:test";
import assert from "node:assert/strict";
import { withRepairAttemptsLock } from "./repair-attempts.lock";

function createGate() {
  let release!: () => void;

  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });

  return { promise, release };
}

test("serializes repair operations for the same project", async () => {
  const firstStarted = createGate();
  const allowFirstToFinish = createGate();
  const events: string[] = [];

  const first = withRepairAttemptsLock("project-a", async () => {
    firstStarted.release();
    await allowFirstToFinish.promise;
    events.push("first");
  });

  await firstStarted.promise;

  let secondStarted = false;

  const second = withRepairAttemptsLock("project-a", async () => {
    secondStarted = true;
    events.push("second");
  });

  await Promise.resolve();

  assert.equal(secondStarted, false);

  allowFirstToFinish.release();

  await Promise.all([first, second]);

  assert.deepEqual(events, ["first", "second"]);
});

test("allows different projects to run concurrently", async () => {
  const firstStarted = createGate();
  const allowFirstToFinish = createGate();

  const first = withRepairAttemptsLock("project-a", async () => {
    firstStarted.release();
    await allowFirstToFinish.promise;
  });

  await firstStarted.promise;

  let secondFinished = false;

  await withRepairAttemptsLock("project-b", async () => {
    secondFinished = true;
  });

  assert.equal(secondFinished, true);

  allowFirstToFinish.release();
  await first;
});

test("releases the project lock when an operation fails", async () => {
  await assert.rejects(
    withRepairAttemptsLock("project-a", async () => {
      throw new Error("Simulated repair failure");
    }),
    /Simulated repair failure/
  );

  let secondFinished = false;

  await withRepairAttemptsLock("project-a", async () => {
    secondFinished = true;
  });

  assert.equal(secondFinished, true);
});

test("prevents concurrent repair operations from losing attempt increments", async () => {
  let attempts = 0;

  const generateRepair = () =>
    withRepairAttemptsLock("project-counter", async () => {
      const current = attempts;
      await new Promise((resolve) => setTimeout(resolve, 10));
      attempts = current + 1;
      return attempts;
    });

  const results = await Promise.all([
    generateRepair(),
    generateRepair(),
  ]);

  assert.deepEqual(results, [1, 2]);
  assert.equal(attempts, 2);
});
