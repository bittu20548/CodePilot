import { randomUUID } from "node:crypto";

export interface PendingProposal {
  id: string;
  path: string;
  proposedContent: string;
  originalHash: string;
  createdAt: string;
  expiresAt: number;
}

const pendingProposals = new Map<string, PendingProposal>();

const PROPOSAL_TTL_MS = 15 * 60 * 1000;
const MAX_PENDING_PROPOSALS = 100;

function pruneExpiredProposals(now: number): void {
  for (const [id, proposal] of pendingProposals) {
    if (now >= proposal.expiresAt) {
      pendingProposals.delete(id);
    }
  }
}

function evictOldestProposalIfFull(): void {
  if (pendingProposals.size < MAX_PENDING_PROPOSALS) {
    return;
  }

  let oldestId: string | undefined;
  let oldestExpiry = Infinity;

  for (const [id, proposal] of pendingProposals) {
    if (proposal.expiresAt < oldestExpiry) {
      oldestId = id;
      oldestExpiry = proposal.expiresAt;
    }
  }

  if (oldestId) {
    pendingProposals.delete(oldestId);
  }
}

export function createPendingProposal(input: {
  path: string;
  proposedContent: string;
  originalHash: string;
}) {
  const now = Date.now();

  pruneExpiredProposals(now);
  evictOldestProposalIfFull();

  const proposal: PendingProposal = {
    id: randomUUID(),
    path: input.path,
    proposedContent: input.proposedContent,
    originalHash: input.originalHash,
    createdAt: new Date(now).toISOString(),
    expiresAt: now + PROPOSAL_TTL_MS,
  };

  pendingProposals.set(proposal.id, proposal);

  return {
    proposalId: proposal.id,
    expiresAt: new Date(proposal.expiresAt).toISOString(),
  };
}

export function getPendingProposal(
  proposalId: string
): PendingProposal | null {
  pruneExpiredProposals(Date.now());

  return pendingProposals.get(proposalId) ?? null;
}

export function deletePendingProposal(proposalId: string): void {
  pendingProposals.delete(proposalId);
}
