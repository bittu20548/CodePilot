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

export function createPendingProposal(input: {
  path: string;
  proposedContent: string;
  originalHash: string;
}) {
  const now = Date.now();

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
  const proposal = pendingProposals.get(proposalId);

  if (!proposal) {
    return null;
  }

  if (Date.now() > proposal.expiresAt) {
    pendingProposals.delete(proposalId);
    return null;
  }

  return proposal;
}

export function deletePendingProposal(proposalId: string): void {
  pendingProposals.delete(proposalId);
}
