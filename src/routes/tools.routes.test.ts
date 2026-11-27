import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { env } from "../config/env";
import toolsRoutes from "./tools.routes";
import { createPendingChangePlan } from "../tools/pending-change-plan.store";

function hash(content: string): string {
  return createHash("sha256")
    .update(content, "utf-8")
    .digest("hex");
}

async function createFixture() {
  const root = path.resolve(process.cwd(), env.WORKSPACE_ROOT);
  const fixture = await fs.mkdtemp(
    path.join(root, "change-plan-route-fixture-")
  );

  await fs.writeFile(
    path.join(fixture, "package.json"),
    JSON.stringify({ name: "route-test-fixture", scripts: {} })
  );

  const original = "const value = 1;\n";
  await fs.writeFile(path.join(fixture, "first.ts"), original);

  return {
    fixture,
    workspace: path.relative(root, fixture),
    original,
  };
}

async function withServer(
  callback: (baseUrl: string) => Promise<void>
) {
  const app = express();
  app.use(express.json());
  app.use("/tools", toolsRoutes);

  const server = http.createServer(app);

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = server.address();

  if (!address || typeof address === "string") {
    throw new Error("Could not determine test server address.");
  }

  try {
    await callback(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) reject(error);
        else resolve();
      });
    });
  }
}

function createPlan(
  workspace: string,
  filePath: string,
  original: string
) {
  const proposedContent = "const value = 2;\n";

  return createPendingChangePlan({
    workspace,
    files: [
      {
        path: filePath,
        proposedContent,
        originalHash: hash(original),
        proposedHash: hash(proposedContent),
        diff: "-const value = 1;\n+const value = 2;",
        instruction: "Update the value.",
      },
    ],
  });
}

test("approves a change plan, applies files, and prevents duplicate approval", async () => {
  const { fixture, workspace, original } = await createFixture();

  try {
    const plan = createPlan(
      workspace,
      `${workspace}/first.ts`,
      original
    );

    await withServer(async (baseUrl) => {
      const response = await fetch(
        `${baseUrl}/tools/approve-change-plan`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ planId: plan.planId }),
        }
      );

      const body = await response.json() as {
        success: boolean;
        data?: {
          result?: { applied?: boolean; filesChanged?: number };
          tests?: { status?: string };
        };
      };

      assert.equal(response.status, 200);
      assert.equal(body.success, true);
      assert.equal(body.data?.result?.applied, true);
      assert.equal(body.data?.result?.filesChanged, 1);
      assert.equal(body.data?.tests?.status, "not_configured");

      assert.equal(
        await fs.readFile(path.join(fixture, "first.ts"), "utf-8"),
        "const value = 2;\n"
      );

      const duplicate = await fetch(
        `${baseUrl}/tools/approve-change-plan`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ planId: plan.planId }),
        }
      );

      assert.equal(duplicate.status, 404);
    });
  } finally {
    await fs.rm(fixture, { recursive: true, force: true });
  }
});

test("rejects a stale change plan without modifying files", async () => {
  const { fixture, workspace, original } = await createFixture();

  try {
    const plan = createPlan(
      workspace,
      `${workspace}/first.ts`,
      original
    );

    await fs.writeFile(
      path.join(fixture, "first.ts"),
      "const value = 99;\n"
    );

    await withServer(async (baseUrl) => {
      const response = await fetch(
        `${baseUrl}/tools/approve-change-plan`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ planId: plan.planId }),
        }
      );

      const body = await response.json() as {
        success: boolean;
        error?: string;
        planConsumed?: boolean;
      };

      assert.equal(response.status, 409);
      assert.equal(body.success, false);
      assert.match(body.error ?? "", /File changed since preview/);
      assert.equal(body.planConsumed, true);

      assert.equal(
        await fs.readFile(path.join(fixture, "first.ts"), "utf-8"),
        "const value = 99;\n"
      );
    });
  } finally {
    await fs.rm(fixture, { recursive: true, force: true });
  }
});

test("rejects a pending change plan without modifying files", async () => {
  const { fixture, workspace, original } = await createFixture();

  try {
    const plan = createPlan(
      workspace,
      `${workspace}/first.ts`,
      original
    );

    await withServer(async (baseUrl) => {
      const response = await fetch(
        `${baseUrl}/tools/reject-change-plan`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ planId: plan.planId }),
        }
      );

      const body = await response.json() as {
        success: boolean;
        data?: { rejected?: boolean };
      };

      assert.equal(response.status, 200);
      assert.equal(body.success, true);
      assert.equal(body.data?.rejected, true);

      assert.equal(
        await fs.readFile(path.join(fixture, "first.ts"), "utf-8"),
        original
      );

      const duplicate = await fetch(
        `${baseUrl}/tools/reject-change-plan`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ planId: plan.planId }),
        }
      );

      assert.equal(duplicate.status, 404);
    });
  } finally {
    await fs.rm(fixture, { recursive: true, force: true });
  }
});

test("rejects malformed change-plan IDs", async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(
      `${baseUrl}/tools/approve-change-plan`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId: "invalid-id" }),
      }
    );

    assert.equal(response.status, 400);
  });
});
