import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";

export interface RepairAttemptsStore {
  getRepairAttempts(project: string): number;
  setRepairAttempts(project: string, count: number): void;
  resetRepairAttempts(project: string): void;
}

export function createRepairAttemptsStore(
  storePath: string
): RepairAttemptsStore {
  const repairAttempts = new Map<string, number>();

  function persistAttempts(next: Map<string, number>): void {
    mkdirSync(dirname(storePath), { recursive: true });

    const temporaryPath =
      `${storePath}.${process.pid}.${randomUUID()}.tmp`;

    let fileDescriptor: number | undefined;

    try {
      fileDescriptor = openSync(temporaryPath, "wx", 0o600);

      writeFileSync(
        fileDescriptor,
        JSON.stringify(Object.fromEntries(next), null, 2),
        "utf8"
      );

      fsyncSync(fileDescriptor);
      closeSync(fileDescriptor);
      fileDescriptor = undefined;

      renameSync(temporaryPath, storePath);
    } catch (error) {
      if (fileDescriptor !== undefined) {
        try {
          closeSync(fileDescriptor);
        } catch {
          // Preserve the original persistence error.
        }
      }

      try {
        rmSync(temporaryPath, { force: true });
      } catch {
        // Preserve the original persistence error.
      }

      throw error;
    }
  }

  function loadAttempts(): void {
    if (!existsSync(storePath)) {
      return;
    }

    const raw = readFileSync(storePath, "utf8");
    let data: unknown;

    try {
      data = JSON.parse(raw);
    } catch {
      throw new Error(
        `Repair-attempt store contains invalid JSON: ${storePath}. ` +
        "Preserve the file for recovery before replacing it."
      );
    }

    if (
      typeof data !== "object" ||
      data === null ||
      Array.isArray(data)
    ) {
      throw new Error("Invalid repair-attempts.json format.");
    }

    for (const [project, count] of Object.entries(data)) {
      if (
        typeof count !== "number" ||
        !Number.isSafeInteger(count) ||
        count < 0
      ) {
        throw new Error(
          `Invalid repair attempt count for project: ${project}`
        );
      }

      repairAttempts.set(project, count);
    }
  }

  loadAttempts();

  return {
    getRepairAttempts(project: string): number {
      return repairAttempts.get(project) ?? 0;
    },

    setRepairAttempts(project: string, count: number): void {
      if (
        !Number.isSafeInteger(count) ||
        count < 0
      ) {
        throw new Error(
          "Repair attempt count must be a non-negative safe integer."
        );
      }

      const next = new Map(repairAttempts);
      next.set(project, count);

      // Persist before changing in-memory state.
      persistAttempts(next);
      repairAttempts.set(project, count);
    },

    resetRepairAttempts(project: string): void {
      if (!repairAttempts.has(project)) {
        return;
      }

      const next = new Map(repairAttempts);
      next.delete(project);

      persistAttempts(next);
      repairAttempts.delete(project);
    },
  };
}

const STORE_PATH = join(
  process.cwd(),
  ".codepilot",
  "repair-attempts.json"
);

const store = createRepairAttemptsStore(STORE_PATH);

export const getRepairAttempts = store.getRepairAttempts;
export const setRepairAttempts = store.setRepairAttempts;
export const resetRepairAttempts = store.resetRepairAttempts;
