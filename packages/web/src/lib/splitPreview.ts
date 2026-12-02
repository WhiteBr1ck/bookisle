import {
  calculateSplit,
  calculateProportionalRefundSplit,
  type SplitDirection,
  type SplitMode,
  type SplitParticipantInput,
  type SplitPayer,
  type SplitResult,
} from '@bookisle/core';

export interface SplitPreviewInput {
  kind: SplitDirection;
  totalCents: number;
  mode: SplitMode;
  payers: Array<{ memberId: string; paidCents: number }>;
  participants: SplitParticipantInput[];
}

export interface SplitPreviewResult {
  ok: true;
  raw: SplitResult;
  sharesByMember: Record<string, number>;
  deltasByMember: Record<string, number>;
  remainderCents: number;
  remainderRecipients: string[];
}

export interface SplitPreviewError {
  ok: false;
  error: string;
}

/**
 * Calls @bookisle/core's calculateSplit directly so frontend preview math
 * is mathematically identical to backend persistence math.
 */
export function previewSplit(input: SplitPreviewInput): SplitPreviewResult | SplitPreviewError {
  if (!Number.isSafeInteger(input.totalCents) || input.totalCents <= 0) {
    return { ok: false, error: 'INVALID_TOTAL' };
  }
  if (input.payers.length === 0 || input.participants.length === 0) {
    return { ok: false, error: 'MISSING_MEMBERS' };
  }

  try {
    const payers: SplitPayer[] = input.payers.map((p) => ({
      memberId: p.memberId,
      amountCents: p.paidCents,
    }));

    const result = calculateSplit({
      direction: input.kind,
      totalCents: input.totalCents,
      mode: input.mode,
      payers,
      participants: input.participants,
    });

    const sharesByMember: Record<string, number> = {};
    for (const part of result.participants) {
      sharesByMember[part.memberId] = part.amountCents;
    }

    const deltasByMember: Record<string, number> = {};
    for (const delta of result.deltas) {
      deltasByMember[delta.memberId] = delta.deltaCents;
    }

    return {
      ok: true,
      raw: result,
      sharesByMember,
      deltasByMember,
      remainderCents: result.remainderCents,
      remainderRecipients: result.remainderRecipients,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'SPLIT_ERROR',
    };
  }
}

export { calculateProportionalRefundSplit };
