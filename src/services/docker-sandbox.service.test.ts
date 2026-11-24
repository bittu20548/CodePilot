import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import {
  createSandboxWorkspace,
} from "./docker-sandbox.service";

const workspaceRoot = path.resolve(process.cwd(), "workspaces");

async function createFixture() {
  return fs.mkdtemp(
    path.join(workspaceRoot, "sandbox-fixture-")
  );
}

test("copies project files and excludes sensitive directories", async () => {
  const fixture = await createFixture();
  let snapshot: Awaited<ReturnType<typeof createSandboxWorkspace>> | undefined;

  try {
    await fs.writeFile(
      path.join(fixture, "package.json"),
      '{"scripts":{"test":"node --test"}}'
    );

    await fs.writeFile(
      path.join(fixture, ".env"),
      "SECRET=test-secret"
    );

    await fs.mkdir(path.join(fixture, "node_modules"));
    await fs.writeFile(
      path.join(fixture, "node_modules", "package.js"),
      "module.exports = true"
    );

    await fs.mkdir(path.join(fixture, ".git"));
    await fs.writeFile(
      path.join(fixture, ".git", "config"),
      "private"
    );

    await fs.mkdir(path.join(fixture, ".codepilot"));
    await fs.writeFile(
      path.join(fixture, ".codepilot", "state.json"),
      "{}"
    );

    const projectPath = path.relative(
      workspaceRoot,
      fixture
    );

    snapshot = await createSandboxWorkspace(projectPath);

    assert.equal(
      await fs.readFile(
        path.join(snapshot.path, "package.json"),
        "utf-8"
      ),
      '{"scripts":{"test":"node --test"}}'
    );

    for (const excluded of [
      ".env",
      "node_modules",
      ".git",
      ".codepilot",
    ]) {
      await assert.rejects(
        fs.access(path.join(snapshot.path, excluded))
      );
    }

    assert.equal(
      await fs.readFile(
        path.join(fixture, ".env"),
        "utf-8"
      ),
      "SECRET=test-secret"
    );
  } finally {
    if (snapshot) await snapshot.cleanup();

    await fs.rm(fixture, {
      recursive: true,
      force: true,
    });
  }
});

test("rejects symbolic links in project files", async () => {
  const fixture = await createFixture();
  let snapshot: Awaited<ReturnType<typeof createSandboxWorkspace>> | undefined;

  try {
    await fs.writeFile(
      path.join(fixture, "safe.js"),
      "console.log('safe')"
    );

    await fs.symlink(
      path.join(fixture, "safe.js"),
      path.join(fixture, "linked.js")
    );

    const projectPath = path.relative(
      workspaceRoot,
      fixture
    );

    await assert.rejects(
      createSandboxWorkspace(projectPath),
      /Symbolic links are not allowed/
    );
  } finally {
    await fs.rm(fixture, {
      recursive: true,
      force: true,
    });
  }
});

test("cleans up temporary snapshot when requested", async () => {
  const fixture = await createFixture();
  let snapshot: Awaited<ReturnType<typeof createSandboxWorkspace>> | undefined;

  try {
    await fs.writeFile(
      path.join(fixture, "index.js"),
      "console.log('hello')"
    );

    const projectPath = path.relative(
      workspaceRoot,
      fixture
    );

    snapshot = await createSandboxWorkspace(projectPath);

    const snapshotPath = snapshot.path;

    await snapshot.cleanup();
    snapshot = undefined;

    await assert.rejects(
      fs.access(snapshotPath)
    );
  } finally {
    if (snapshot) await snapshot.cleanup();

    await fs.rm(fixture, {
      recursive: true,
      force: true,
    });
  }
});
