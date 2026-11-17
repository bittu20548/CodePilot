
import fs from "node:fs/promises";
import path from "node:path";
import { env } from "../config/env";

const workspaceRoot = path.resolve(
  process.cwd(),
  env.WORKSPACE_ROOT
);

const MAX_FILE_SIZE = 1024 * 1024; // 1 MB

function isInsideWorkspace(
  root: string,
  target: string
): boolean {
  const relativePath = path.relative(root, target);

  return (
    relativePath === "" ||
    (!relativePath.startsWith("..") &&
      !path.isAbsolute(relativePath))
  );
}

export async function resolveWorkspacePath(
  requestedPath: string
): Promise<string> {
  if (
    !requestedPath ||
    requestedPath.includes("\0") ||
    path.isAbsolute(requestedPath)
  ) {
    throw new Error("Invalid workspace path");
  }

  const segments = requestedPath.split(/[\\/]+/);

  if (
    segments.some(
      (segment) => segment === ".." || segment === "."
    )
  ) {
    throw new Error("Path traversal is not allowed");
  }

  const rootRealPath = await fs.realpath(workspaceRoot);

  const targetPath = path.resolve(
    rootRealPath,
    ...segments
  );

  if (!isInsideWorkspace(rootRealPath, targetPath)) {
    throw new Error("Access outside workspace is forbidden");
  }

  // Reject symbolic links in every path segment.
  let currentPath = rootRealPath;

  for (const segment of segments) {
    currentPath = path.join(currentPath, segment);

    const stats = await fs.lstat(currentPath);

    if (stats.isSymbolicLink()) {
      throw new Error("Symbolic links are not allowed");
    }
  }

  const realTargetPath = await fs.realpath(targetPath);

  if (!isInsideWorkspace(rootRealPath, realTargetPath)) {
    throw new Error("Access outside workspace is forbidden");
  }

  return realTargetPath;
}

export async function readWorkspaceFile(
  requestedPath: string
): Promise<string> {
  const safePath = await resolveWorkspacePath(requestedPath);

  const stats = await fs.stat(safePath);

  if (!stats.isFile()) {
    throw new Error("Path is not a regular file");
  }

  if (stats.size > MAX_FILE_SIZE) {
    throw new Error("File exceeds the 1 MB size limit");
  }

  return fs.readFile(safePath, "utf-8");
}
