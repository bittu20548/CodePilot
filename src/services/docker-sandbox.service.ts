
import fs from "node:fs/promises";
import path from "node:path";
import { resolveWorkspacePath } from "../security/workspace";
import { env } from "../config/env";

const EXCLUDED_NAMES = new Set([
  ".git",
  "node_modules",
  ".codepilot",
  ".ssh",
  ".aws",
  ".gnupg",
  ".npmrc",
  ".netrc",
  ".pypirc",
]);

const SENSITIVE_EXTENSIONS = new Set([
  ".pem",
  ".key",
  ".p12",
  ".pfx",
  ".crt",
  ".cer",
]);

const MAX_FILES = 5_000;
const MAX_TOTAL_SIZE = 100 * 1024 * 1024;

interface CopyStats {
  files: number;
  totalSize: number;
}

function shouldExcludeEntry(name: string): boolean {
  if (EXCLUDED_NAMES.has(name)) {
    return true;
  }

  if (/^\.env(?:\.|$)/.test(name)) {
    return true;
  }

  return SENSITIVE_EXTENSIONS.has(
    path.extname(name).toLowerCase()
  );
}

async function copyDirectory(
  source: string,
  destination: string,
  stats: CopyStats
): Promise<void> {
  const entries = await fs.readdir(source, {
    withFileTypes: true,
  });

  for (const entry of entries) {
    if (shouldExcludeEntry(entry.name)) {
      continue;
    }

    const sourcePath = path.join(source, entry.name);
    const destinationPath = path.join(destination, entry.name);
    const metadata = await fs.lstat(sourcePath);

    if (metadata.isSymbolicLink()) {
      throw new Error(
        `Symbolic links are not allowed in sandbox: ${entry.name}`
      );
    }

    if (metadata.isDirectory()) {
      await fs.mkdir(destinationPath, {
        recursive: true,
      });

      await copyDirectory(
        sourcePath,
        destinationPath,
        stats
      );

      continue;
    }

    if (!metadata.isFile()) {
      throw new Error(
        `Unsupported file type in sandbox: ${entry.name}`
      );
    }

    stats.files += 1;
    stats.totalSize += metadata.size;

    if (stats.files > MAX_FILES) {
      throw new Error(
        "Sandbox workspace exceeds 5,000 files"
      );
    }

    if (stats.totalSize > MAX_TOTAL_SIZE) {
      throw new Error(
        "Sandbox workspace exceeds 100 MB"
      );
    }

    await fs.copyFile(sourcePath, destinationPath);
  }
}

export async function createSandboxWorkspace(
  projectPath: string
): Promise<{
  path: string;
  cleanup: () => Promise<void>;
}> {
  const projectRoot = await resolveWorkspacePath(projectPath);
  const projectStats = await fs.stat(projectRoot);

  if (!projectStats.isDirectory()) {
    throw new Error("Project path must be a directory");
  }

  const workspaceRoot = await fs.realpath(
    path.resolve(process.cwd(), env.WORKSPACE_ROOT)
  );

  const relativePath = path.relative(
    workspaceRoot,
    projectRoot
  );

  if (
    relativePath.startsWith("..") ||
    path.isAbsolute(relativePath)
  ) {
    throw new Error(
      "Project must remain inside the workspace root"
    );
  }

  const sandboxPath = await fs.mkdtemp(
    path.join(workspaceRoot, ".codepilot-sandbox-")
  );

  try {
    await copyDirectory(projectRoot, sandboxPath, {
      files: 0,
      totalSize: 0,
    });

    // Allow the non-root Docker user to read the snapshot.
    async function makeReadable(
      directory: string
    ): Promise<void> {
      await fs.chmod(directory, 0o755);

      const entries = await fs.readdir(directory, {
        withFileTypes: true,
      });

      for (const entry of entries) {
        const entryPath = path.join(directory, entry.name);

        if (entry.isDirectory()) {
          await makeReadable(entryPath);
        } else {
          await fs.chmod(entryPath, 0o444);
        }
      }
    }

    await makeReadable(sandboxPath);

    return {
      path: sandboxPath,
      cleanup: async () => {
        await fs.rm(sandboxPath, {
          recursive: true,
          force: true,
        });
      },
    };
  } catch (error) {
    await fs.rm(sandboxPath, {
      recursive: true,
      force: true,
    });

    throw error;
  }
}
