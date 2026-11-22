import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

const STORE_PATH = join(
  process.cwd(),
  ".codepilot",
  "repair-attempts.json"
);

const repairAttempts = new Map<string, number>();

function persistAttempts(next: Map<string, number>): void {
  mkdirSync(dirname(STORE_PATH), { recursive: true });

  const temporaryPath = `${STORE_PATH}.tmp`;
  const data = Object.fromEntries(next);

  writeFileSync(
    temporaryPath,
    JSON.stringify(data, null, 2),
    "utf8"
  );

  renameSync(temporaryPath, STORE_PATH);
}

function loadAttempts(): void {
  if (!existsSync(STORE_PATH)) {
    return;
  }

  const raw = readFileSync(STORE_PATH, "utf8");
  const data: unknown = JSON.parse(raw);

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
      !Number.isInteger(count) ||
      count < 0
    ) {
      throw new Error(
        `Invalid repair attempt count for project: ${project}`
      );
    }

    repairAttempts.set(project, count);
  }
}

// Load saved counts when this module is initialized.
loadAttempts();

export function getRepairAttempts(project: string): number {
  return repairAttempts.get(project) ?? 0;
}

export function setRepairAttempts(
  project: string,
  count: number
): void {
  const next = new Map(repairAttempts);
  next.set(project, count);

  // Persist before updating in-memory state.
  persistAttempts(next);

  repairAttempts.set(project, count);
}

export function resetRepairAttempts(project: string): void {
  if (!repairAttempts.has(project)) {
    return;
  }

  const next = new Map(repairAttempts);
  next.delete(project);

  persistAttempts(next);

  repairAttempts.delete(project);
}
