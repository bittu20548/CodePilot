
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

test("copies project files and excludes sensitive files and directories", async () => {
  const fixture = await createFixture();

  let snapshot:
    | Awaited<ReturnType<typeof createSandboxWorkspace>>
    | undefined;

  try {
    // Normal project file must be copied.
    await fs.writeFile(
      path.join(fixture, "package.json"),
      '{"scripts":{"test":"node --test"}}'
    );

    await fs.writeFile(
      path.join(fixture, "index.js"),
      "console.log('safe project file')"
    );

    // Environment files.
    await fs.writeFile(
      path.join(fixture, ".env"),
      "SECRET=test-secret"
    );

    // Credential and configuration files.
    const sensitiveFiles = [
      ".env.local",
      ".env.production",
      ".npmrc",
      ".netrc",
      ".pypirc",
      "private.pem",
      "private.key",
      "certificate.crt",
      "certificate.cer",
      "certificate.p12",
      "certificate.pfx",
    ];

    for (const filename of sensitiveFiles) {
      await fs.writeFile(
        path.join(fixture, filename),
        "test-secret"
      );
    }

    // Sensitive directories.
    const sensitiveDirectories = [
      ".ssh",
      ".aws",
      ".gnupg",
      "node_modules",
      ".git",
      ".codepilot",
    ];

    for (const directory of sensitiveDirectories) {
      await fs.mkdir(
        path.join(fixture, directory)
      );

      await fs.writeFile(
        path.join(fixture, directory, "credentials"),
        "test-secret"
      );
    }

    const projectPath = path.relative(
      workspaceRoot,
      fixture
    );

    snapshot = await createSandboxWorkspace(projectPath);

    // Verify normal files are copied.
    assert.equal(
      await fs.readFile(
        path.join(snapshot.path, "package.json"),
        "utf-8"
      ),
      '{"scripts":{"test":"node --test"}}'
    );

    assert.equal(
      await fs.readFile(
        path.join(snapshot.path, "index.js"),
        "utf-8"
      ),
      "console.log('safe project file')"
    );

    // Verify sensitive files are excluded.
    const excludedFiles = [
      ".env",
      ...sensitiveFiles,
    ];

    for (const filename of excludedFiles) {
      await assert.rejects(
        fs.access(
          path.join(snapshot.path, filename)
        )
      );
    }

    // Verify sensitive directories are excluded.
    for (const directory of sensitiveDirectories) {
      await assert.rejects(
        fs.access(
          path.join(snapshot.path, directory)
        )
      );
    }

    // Original project files must remain untouched.
    assert.equal(
      await fs.readFile(
        path.join(fixture, ".env"),
        "utf-8"
      ),
      "SECRET=test-secret"
    );

    assert.equal(
      await fs.readFile(
        path.join(fixture, ".npmrc"),
        "utf-8"
      ),
      "test-secret"
    );
  } finally {
    if (snapshot) {
      await snapshot.cleanup();
    }

    await fs.rm(fixture, {
      recursive: true,
      force: true,
    });
  }
});


test("does not create a snapshot when already aborted", async () => {
  const fixture = await createFixture();
  const controller = new AbortController();
  const abortReason = new Error("Client disconnected");

  try {
    await fs.writeFile(
      path.join(fixture, "index.js"),
      "console.log('hello')"
    );

    const projectPath = path.relative(workspaceRoot, fixture);

    const before = (await fs.readdir(workspaceRoot))
      .filter((name) => name.startsWith(".codepilot-sandbox-"))
      .sort();

    controller.abort(abortReason);

    await assert.rejects(
      createSandboxWorkspace(projectPath, controller.signal),
      (error) => error === abortReason
    );

    const after = (await fs.readdir(workspaceRoot))
      .filter((name) => name.startsWith(".codepilot-sandbox-"))
      .sort();

    assert.deepEqual(after, before);
  } finally {
    await fs.rm(fixture, {
      recursive: true,
      force: true,
    });
  }
});


test("removes partial snapshot when cancelled during file copying", async () => {
  const fixture = await createFixture();
  const controller = new AbortController();
  const abortReason = new Error("Client disconnected");
  const originalCopyFile = fs.copyFile;

  try {
    await fs.writeFile(
      path.join(fixture, "index.js"),
      "console.log('hello')"
    );

    const projectPath = path.relative(workspaceRoot, fixture);

    const before = (await fs.readdir(workspaceRoot))
      .filter((name) => name.startsWith(".codepilot-sandbox-"));

    fs.copyFile = async (...args: Parameters<typeof fs.copyFile>) => {
      await originalCopyFile(...args);
      controller.abort(abortReason);
    };

    await assert.rejects(
      createSandboxWorkspace(projectPath, controller.signal),
      (error) => error === abortReason
    );

    const after = (await fs.readdir(workspaceRoot))
      .filter((name) => name.startsWith(".codepilot-sandbox-"));

    assert.deepEqual(after, before);
  } finally {
    fs.copyFile = originalCopyFile;

    await fs.rm(fixture, {
      recursive: true,
      force: true,
    });
  }
});

test("rejects symbolic links in project files", async () => {
  const fixture = await createFixture();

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

  let snapshot:
    | Awaited<ReturnType<typeof createSandboxWorkspace>>
    | undefined;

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
    if (snapshot) {
      await snapshot.cleanup();
    }

    await fs.rm(fixture, {
      recursive: true,
      force: true,
    });
  }
});
