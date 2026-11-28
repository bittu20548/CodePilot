import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { projectAnalyzerTool } from "./project-analyzer.tool";

test("classifies configuration files without treating documentation as configuration", async () => {
  const workspaceRoot = path.resolve(
    process.cwd(),
    process.env.WORKSPACE_ROOT ?? "./workspaces"
  );

  await fs.mkdir(workspaceRoot, { recursive: true });

  const fixturePath = await fs.mkdtemp(
    path.join(workspaceRoot, "phase14-project-analyzer-")
  );

  try {
    await Promise.all([
      fs.writeFile(path.join(fixturePath, "README.md"), "# Example"),
      fs.writeFile(path.join(fixturePath, ".gitignore"), "node_modules"),
      fs.writeFile(path.join(fixturePath, "package.json"), '{"name":"fixture"}'),
      fs.writeFile(path.join(fixturePath, "tsconfig.json"), '{"compilerOptions":{}}'),
      fs.writeFile(path.join(fixturePath, "Dockerfile"), "FROM node:22-alpine"),
    ]);

    const result = await projectAnalyzerTool.execute({
      path: path.basename(fixturePath),
    }) as { configFiles: string[] };

    assert.deepEqual(
      [...result.configFiles].sort(),
      ["Dockerfile", "package.json", "tsconfig.json"].sort()
    );
  } finally {
    await fs.rm(fixturePath, { recursive: true, force: true });
  }
});
