import { randomUUID } from "node:crypto";

export interface PendingChangePlanFile {
  path: string;
  proposedContent: string;
  originalHash: string;
  proposedHash: string;
  diff: string;
  instruction: string;
}

export interface PendingChangePlan {
  id: string;
  workspace: string;
  files: PendingChangePlanFile[];
  createdAt: string;
  expiresAt: number;
}

const pendingChangePlans = new Map<string, PendingChangePlan>();

const CHANGE_PLAN_TTL_MS = 15 * 60 * 1000;
const MAX_FILES_PER_PLAN = 10;
const MAX_FILE_BYTES = 1_000_000;
const MAX_TOTAL_BYTES = 5_000_000;

export function createPendingChangePlan(input: {
  workspace: string;
  files: PendingChangePlanFile[];
}) {
  if (
    !Array.isArray(input.files) ||
    input.files.length === 0 ||
    input.files.length > MAX_FILES_PER_PLAN
  ) {
    throw new Error(
      `A change plan must contain between 1 and ${MAX_FILES_PER_PLAN} files.`
    );
  }

  const paths = input.files.map((file) => file.path);

  if (
    paths.some((filePath) => !filePath || filePath.length > 500) ||
    new Set(paths).size !== paths.length
  ) {
    throw new Error("Change plan contains invalid or duplicate paths.");
  }

  let totalBytes = 0;

  for (const file of input.files) {
    if (
      !/^[a-f0-9]{64}$/.test(file.originalHash) ||
      !/^[a-f0-9]{64}$/.test(file.proposedHash)
    ) {
      throw new Error(`Invalid content hash for ${file.path}.`);
    }

    const fileBytes = Buffer.byteLength(
      file.proposedContent,
      "utf-8"
    );

    if (fileBytes > MAX_FILE_BYTES) {
      throw new Error(`Proposed file exceeds 1 MB: ${file.path}`);
    }

    totalBytes += fileBytes;

    if (totalBytes > MAX_TOTAL_BYTES) {
      throw new Error("Change plan exceeds the 5 MB total size limit.");
    }
  }

  if (!input.workspace || input.workspace.length > 300) {
    throw new Error("Invalid change-plan workspace.");
  }

  const now = Date.now();

  const plan: PendingChangePlan = {
    id: randomUUID(),
    workspace: input.workspace,
    files: input.files.map((file) => ({ ...file })),
    createdAt: new Date(now).toISOString(),
    expiresAt: now + CHANGE_PLAN_TTL_MS,
  };

  pendingChangePlans.set(plan.id, plan);

  return {
    planId: plan.id,
    expiresAt: new Date(plan.expiresAt).toISOString(),
    fileCount: plan.files.length,
  };
}

export function getPendingChangePlan(
  planId: string
): PendingChangePlan | null {
  const plan = pendingChangePlans.get(planId);

  if (!plan) {
    return null;
  }

  if (Date.now() > plan.expiresAt) {
    pendingChangePlans.delete(planId);
    return null;
  }

  return {
    ...plan,
    files: plan.files.map((file) => ({ ...file })),
  };
}

export function deletePendingChangePlan(planId: string): void {
  pendingChangePlans.delete(planId);
}
