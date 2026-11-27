import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { env } from "../config/env";
import {
  applyMultipleFileEdits,
} from "./multi-file-edit.service";

function hash(content: string): string {
  return createHash("sha256")
    .update(content, "utf-8")
    .digest("hex");
}

async function createFixture() {
  const root = path.resolve(process.cwd(), env.WORKSPACE_ROOT);
  const fixture = await fs.mkdtemp(
    path.join(root, "multi-edit-fixture-")
  );

  await fs.writeFile(path.join(fixture, "first.ts"), "const first = 1;\n");
  await fs.writeFile(path.join(fixture, "second.ts"), "const second = 2;\n");

  return {
    fixture,
    projectPath: path.relative(root, fixture),
  };
}

test("applies multiple files after validating every original hash", async () => {
  const { fixture, projectPath } = await createFixture();

  try {
    const result = await applyMultipleFileEdits([
      {
        path: `${projectPath}/first.ts`,
        content: "const first = 10;\n",
        expectedOriginalHash: hash("const first = 1;\n"),
      },
      {
        path: `${projectPath}/second.ts`,
        content: "const second = 20;\n",
        expectedOriginalHash: hash("const second = 2;\n"),
      },
    ]);

    assert.equal(result.applied, true);
    assert.equal(result.filesChanged, 2);

    assert.equal(
      await fs.readFile(path.join(fixture, "first.ts"), "utf-8"),
      "const first = 10;\n"
    );

    assert.equal(
      await fs.readFile(path.join(fixture, "second.ts"), "utf-8"),
      "const second = 20;\n"
    );
  } finally {
    await fs.rm(fixture, { recursive: true, force: true });
  }
});

test("rejects a stale hash without modifying any file", async () => {
  const { fixture, projectPath } = await createFixture();

  try {
    await assert.rejects(
      applyMultipleFileEdits([
        {
          path: `${projectPath}/first.ts`,
          content: "const first = 10;\n",
          expectedOriginalHash: hash("const first = 1;\n"),
        },
        {
          path: `${projectPath}/second.ts`,
          content: "const second = 20;\n",
          expectedOriginalHash: hash("stale content"),
        },
      ]),
      /File changed since preview/
    );

    assert.equal(
      await fs.readFile(path.join(fixture, "first.ts"), "utf-8"),
      "const first = 1;\n"
    );

    assert.equal(
      await fs.readFile(path.join(fixture, "second.ts"), "utf-8"),
      "const second = 2;\n"
    );
  } finally {
    await fs.rm(fixture, { recursive: true, force: true });
  }
});

test("rejects duplicate paths", async () => {
  const { fixture, projectPath } = await createFixture();

  try {
    await assert.rejects(
      applyMultipleFileEdits([
        {
          path: `${projectPath}/first.ts`,
          content: "const first = 10;\n",
          expectedOriginalHash: hash("const first = 1;\n"),
        },
        {
          path: `${projectPath}/first.ts`,
          content: "const first = 20;\n",
          expectedOriginalHash: hash("const first = 1;\n"),
        },
      ]),
      /duplicate file paths/
    );
  } finally {
    await fs.rm(fixture, { recursive: true, force: true });
  }
});

test("rejects different path spellings resolving to the same file", async () => {
  const { fixture, projectPath } = await createFixture();

  try {
    const backslashPath =
      `${projectPath.replaceAll("/", "\\\\")}\\\\first.ts`;

    await assert.rejects(
      applyMultipleFileEdits([
        {
          path: `${projectPath}/first.ts`,
          content: "const first = 10;\n",
          expectedOriginalHash: hash("const first = 1;\n"),
        },
        {
          path: backslashPath,
          content: "const first = 20;\n",
          expectedOriginalHash: hash("const first = 1;\n"),
        },
      ]),
      /duplicate file paths/
    );

    assert.equal(
      await fs.readFile(path.join(fixture, "first.ts"), "utf-8"),
      "const first = 1;\n"
    );
  } finally {
    await fs.rm(fixture, { recursive: true, force: true });
  }
});

test("rejects paths outside the workspace", async () => {
  await assert.rejects(
    applyMultipleFileEdits([
      {
        path: "../outside.ts",
        content: "unsafe",
        expectedOriginalHash: hash("original"),
      },
    ]),
    /Path traversal|Invalid workspace path/
  );
});

test("does not rewrite files whose proposed content is unchanged", async () => {
  const { fixture, projectPath } = await createFixture();

  try {
    const result = await applyMultipleFileEdits([
      {
        path: `${projectPath}/first.ts`,
        content: "const first = 1;\n",
        expectedOriginalHash: hash("const first = 1;\n"),
      },
    ]);

    assert.equal(result.filesChanged, 0);
    assert.equal(result.filesUnchanged, 1);
  } finally {
    await fs.rm(fixture, { recursive: true, force: true });
  }
});

test("preserves the original file permission mode", async () => {
  const { fixture, projectPath } = await createFixture();

  try {
    const filePath = path.join(fixture, "first.ts");
    await fs.chmod(filePath, 0o755);

    await applyMultipleFileEdits([
      {
        path: `${projectPath}/first.ts`,
        content: "const first = 10;\n",
        expectedOriginalHash: hash("const first = 1;\n"),
      },
    ]);

    const stats = await fs.stat(filePath);
    assert.equal(stats.mode & 0o777, 0o755);
  } finally {
    await fs.rm(fixture, { recursive: true, force: true });
  }
});
