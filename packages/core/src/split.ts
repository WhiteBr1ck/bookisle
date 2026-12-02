import {
  BASIS_POINTS_TOTAL,
  BookIsleMathError,
  assertNonNegativeCents,
  assertPositiveCents,
  assertSafeCents,
  bigIntToSafeCents,
  compareIds,
  type Cents,
} from './money.js';
import type {
  ProportionalRefundSplitInput,
  SplitDirection,
  SplitInput,
  SplitMemberDelta,
  SplitMode,
  SplitParticipant,
  SplitPayer,
  SplitResult,
} from './types.js';

const VALID_DIRECTIONS: ReadonlySet<string> = new Set<SplitDirection>(['expense', 'income']);
const VALID_MODES: ReadonlySet<string> = new Set<SplitMode>([
  'equal',
  'percentage',
  'shares',
  'exact',
]);

function assertValidMemberId(memberId: unknown, context: string): asserts memberId is string {
  if (typeof memberId !== 'string' || memberId.trim().length === 0) {
    throw new BookIsleMathError(
      'INVALID_MEMBER_ID',
      `${context} must have a non-empty string memberId`,
    );
  }
}

interface WeightedAllocationEntry {
  memberId: string;
  weight: bigint;
}

interface WeightedAllocationItem {
  memberId: string;
  baseCents: Cents;
  remainderCents: Cents;
  amountCents: Cents;
}

interface WeightedAllocationOutput {
  items: WeightedAllocationItem[];
  remainderCents: Cents;
  remainderRecipients: string[];
}

/**
 * Allocates `totalCents` across weighted entries using exact BigInt rational arithmetic
 * and the deterministic Largest Remainder Method (Hamilton's Method / 最大余数法).
 *
 * Tie-breaking order:
 * 1. Exact remainder numerator `(total * weight) % totalWeight` DESC
 * 2. `memberId` lexicographical code-unit ASC
 *
 * Zero floating-point operations are performed.
 */
function allocateByExactWeights(
  totalCents: Cents,
  entries: readonly WeightedAllocationEntry[],
): WeightedAllocationOutput {
  assertPositiveCents(totalCents, 'totalCents');
  const total = BigInt(totalCents);

  let totalWeight = 0n;
  for (const entry of entries) {
    if (entry.weight < 0n) {
      throw new BookIsleMathError('INVALID_SHARES', 'Allocation weight cannot be negative');
    }
    totalWeight += entry.weight;
  }
  if (totalWeight <= 0n) {
    throw new BookIsleMathError('ZERO_TOTAL_SHARES', 'Total allocation weight must be > 0');
  }

  const computed = entries.map((entry, index) => {
    const numerator = total * entry.weight;
    const base = numerator / totalWeight;
    const remainderNumerator = numerator % totalWeight;
    return {
      index,
      memberId: entry.memberId,
      base,
      remainderNumerator,
      extra: 0n,
    };
  });

  let sumBase = 0n;
  for (const row of computed) {
    sumBase += row.base;
  }

  const remainderBig = total - sumBase;
  const remainderCount = bigIntToSafeCents(remainderBig, 'remainderCents');
  if (remainderCount < 0 || remainderCount >= entries.length) {
    throw new BookIsleMathError(
      'INVARIANT_VIOLATION',
      `Unexpected remainder count ${remainderCount} for ${entries.length} participants`,
    );
  }

  const ranked = [...computed].sort((a, b) => {
    if (a.remainderNumerator !== b.remainderNumerator) {
      return a.remainderNumerator > b.remainderNumerator ? -1 : 1;
    }
    return compareIds(a.memberId, b.memberId);
  });

  const remainderRecipients: string[] = [];
  for (let i = 0; i < remainderCount; i++) {
    const recipient = ranked[i];
    if (!recipient || recipient.remainderNumerator === 0n) {
      throw new BookIsleMathError(
        'INVARIANT_VIOLATION',
        'Largest Remainder invariant violated: attempted to award remainder cent to zero-remainder entry',
      );
    }
    recipient.extra = 1n;
    remainderRecipients.push(recipient.memberId);
  }

  const items: WeightedAllocationItem[] = computed.map((row) => {
    const baseCents = bigIntToSafeCents(row.base, `baseCents(${row.memberId})`);
    const remainderCents = bigIntToSafeCents(row.extra, `remainderCents(${row.memberId})`);
    const amountCents = bigIntToSafeCents(row.base + row.extra, `amountCents(${row.memberId})`);
    return {
      memberId: row.memberId,
      baseCents,
      remainderCents,
      amountCents,
    };
  });

  return {
    items,
    remainderCents: remainderCount,
    remainderRecipients,
  };
}

/**
 * Runtime verifier enforcing every conservation invariant of a `SplitResult`.
 * Used both at the end of `calculateSplit` and before aggregating persisted splits.
 */
export function assertValidSplitResult(result: SplitResult): void {
  if (!VALID_DIRECTIONS.has(result.direction)) {
    throw new BookIsleMathError('INVALID_DIRECTION', `Invalid split direction: ${String(result.direction)}`);
  }
  if (!VALID_MODES.has(result.mode)) {
    throw new BookIsleMathError('INVALID_SPLIT_MODE', `Invalid split mode: ${String(result.mode)}`);
  }
  assertPositiveCents(result.totalCents, 'totalCents');

  const totalBig = BigInt(result.totalCents);

  if (!Array.isArray(result.payers) || result.payers.length === 0) {
    throw new BookIsleMathError('EMPTY_PAYERS', 'SplitResult must contain at least one payer');
  }
  if (!Array.isArray(result.participants) || result.participants.length === 0) {
    throw new BookIsleMathError(
      'EMPTY_PARTICIPANTS',
      'SplitResult must contain at least one participant',
    );
  }

  const payerMap = new Map<string, bigint>();
  let payerSum = 0n;
  for (let i = 0; i < result.payers.length; i++) {
    const payer = result.payers[i]!;
    assertValidMemberId(payer.memberId, `payers[${i}]`);
    assertNonNegativeCents(payer.amountCents, `payers[${i}].amountCents`);
    if (payerMap.has(payer.memberId)) {
      throw new BookIsleMathError('DUPLICATE_MEMBER', `Duplicate payer memberId: ${payer.memberId}`);
    }
    const amt = BigInt(payer.amountCents);
    payerMap.set(payer.memberId, amt);
    payerSum += amt;
  }
  if (payerSum !== totalBig) {
    throw new BookIsleMathError(
      'INVARIANT_VIOLATION',
      `Payer sum (${payerSum}) does not equal totalCents (${totalBig})`,
    );
  }

  const participantMap = new Map<string, bigint>();
  let shareSum = 0n;
  let baseSum = 0n;
  let remSum = 0n;
  for (let i = 0; i < result.participants.length; i++) {
    const part = result.participants[i]!;
    assertValidMemberId(part.memberId, `participants[${i}]`);
    assertNonNegativeCents(part.amountCents, `participants[${i}].amountCents`);
    assertNonNegativeCents(part.baseCents, `participants[${i}].baseCents`);
    assertNonNegativeCents(part.remainderCents, `participants[${i}].remainderCents`);
    if (part.remainderCents !== 0 && part.remainderCents !== 1) {
      throw new BookIsleMathError(
        'INVARIANT_VIOLATION',
        `Participant ${part.memberId} has invalid remainderCents: ${part.remainderCents}`,
      );
    }
    if (BigInt(part.baseCents) + BigInt(part.remainderCents) !== BigInt(part.amountCents)) {
      throw new BookIsleMathError(
        'INVARIANT_VIOLATION',
        `Participant ${part.memberId} baseCents + remainderCents !== amountCents`,
      );
    }
    if (participantMap.has(part.memberId)) {
      throw new BookIsleMathError(
        'DUPLICATE_MEMBER',
        `Duplicate participant memberId: ${part.memberId}`,
      );
    }
    const amt = BigInt(part.amountCents);
    participantMap.set(part.memberId, amt);
    shareSum += amt;
    baseSum += BigInt(part.baseCents);
    remSum += BigInt(part.remainderCents);
  }

  if (shareSum !== totalBig) {
    throw new BookIsleMathError(
      'INVARIANT_VIOLATION',
      `Participant share sum (${shareSum}) does not equal totalCents (${totalBig})`,
    );
  }
  assertNonNegativeCents(result.remainderCents, 'remainderCents');
  if (BigInt(result.remainderCents) !== remSum || baseSum + remSum !== totalBig) {
    throw new BookIsleMathError(
      'INVARIANT_VIOLATION',
      `Remainder sum (${remSum}) mismatch with remainderCents (${result.remainderCents})`,
    );
  }
  if (result.remainderRecipients.length !== result.remainderCents) {
    throw new BookIsleMathError(
      'INVARIANT_VIOLATION',
      `remainderRecipients length (${result.remainderRecipients.length}) !== remainderCents (${result.remainderCents})`,
    );
  }

  // Verify deltas match exact member paid/share & sum to 0
  const expectedMembers = new Set<string>([...payerMap.keys(), ...participantMap.keys()]);
  const seenDeltaMembers = new Set<string>();
  let deltaSum = 0n;

  for (let i = 0; i < result.deltas.length; i++) {
    const d = result.deltas[i]!;
    assertValidMemberId(d.memberId, `deltas[${i}]`);
    assertNonNegativeCents(d.paidCents, `deltas[${i}].paidCents`);
    assertNonNegativeCents(d.shareCents, `deltas[${i}].shareCents`);
    assertSafeCents(d.deltaCents, `deltas[${i}].deltaCents`);

    if (seenDeltaMembers.has(d.memberId)) {
      throw new BookIsleMathError('DUPLICATE_MEMBER', `Duplicate delta memberId: ${d.memberId}`);
    }
    seenDeltaMembers.add(d.memberId);

    const expectedPaid = payerMap.get(d.memberId) ?? 0n;
    const expectedShare = participantMap.get(d.memberId) ?? 0n;
    if (BigInt(d.paidCents) !== expectedPaid || BigInt(d.shareCents) !== expectedShare) {
      throw new BookIsleMathError(
        'INVARIANT_VIOLATION',
        `Delta mismatch for member ${d.memberId}`,
      );
    }

    const expectedDelta =
      result.direction === 'expense'
        ? expectedPaid - expectedShare
        : expectedShare - expectedPaid;
    if (BigInt(d.deltaCents) !== expectedDelta) {
      throw new BookIsleMathError(
        'INVARIANT_VIOLATION',
        `Delta sign/value mismatch for member ${d.memberId}: expected ${expectedDelta}, got ${d.deltaCents}`,
      );
    }
    deltaSum += BigInt(d.deltaCents);
  }

  if (seenDeltaMembers.size !== expectedMembers.size) {
    throw new BookIsleMathError(
      'INVARIANT_VIOLATION',
      `Delta member count (${seenDeltaMembers.size}) does not match involved members (${expectedMembers.size})`,
    );
  }
  for (const m of expectedMembers) {
    if (!seenDeltaMembers.has(m)) {
      throw new BookIsleMathError('INVARIANT_VIOLATION', `Missing delta for member ${m}`);
    }
  }

  if (deltaSum !== 0n || result.zeroSumCheck !== 0) {
    throw new BookIsleMathError(
      'INVARIANT_VIOLATION',
      `Split deltas do not conserve zero-sum: sum=${deltaSum}, zeroSumCheck=${result.zeroSumCheck}`,
    );
  }
}

/**
 * Calculates an exact, zero-error AA split for either an `expense` (multi-payer -> participants)
 * or an `income` / refund (multi-receiver -> beneficiaries).
 *
 * Modes:
 * - `equal`: divides evenly with Largest Remainder Method.
 * - `percentage`: integer basis points `0..10000` (must sum to `10000`), Largest Remainder Method.
 * - `shares`: non-negative integer shares (`sum > 0`), exact BigInt rational arithmetic + Largest Remainder Method.
 * - `exact`: explicit non-negative integer cents per participant (must sum to `totalCents`).
 */
export function calculateSplit(input: SplitInput): SplitResult {
  if (!VALID_DIRECTIONS.has(input.direction)) {
    throw new BookIsleMathError(
      'INVALID_DIRECTION',
      `direction must be 'expense' or 'income', received: ${String(input.direction)}`,
    );
  }
  if (!VALID_MODES.has(input.mode)) {
    throw new BookIsleMathError(
      'INVALID_SPLIT_MODE',
      `mode must be 'equal' | 'percentage' | 'shares' | 'exact', received: ${String(input.mode)}`,
    );
  }
  assertPositiveCents(input.totalCents, 'totalCents');

  if (!Array.isArray(input.payers) || input.payers.length === 0) {
    throw new BookIsleMathError('EMPTY_PAYERS', 'At least one payer/receiver is required');
  }
  if (!Array.isArray(input.participants) || input.participants.length === 0) {
    throw new BookIsleMathError('EMPTY_PARTICIPANTS', 'At least one participant is required');
  }

  // Validate payers (or receivers for income)
  const payerMap = new Map<string, Cents>();
  const normalizedPayers: SplitPayer[] = [];
  let payerSum = 0n;

  for (let i = 0; i < input.payers.length; i++) {
    const p = input.payers[i]!;
    assertValidMemberId(p.memberId, `payers[${i}]`);
    assertNonNegativeCents(p.amountCents, `payers[${i}].amountCents`);
    if (payerMap.has(p.memberId)) {
      throw new BookIsleMathError('DUPLICATE_MEMBER', `Duplicate payer memberId: ${p.memberId}`);
    }
    payerMap.set(p.memberId, p.amountCents);
    normalizedPayers.push({ memberId: p.memberId, amountCents: p.amountCents });
    payerSum += BigInt(p.amountCents);
  }

  if (payerSum !== BigInt(input.totalCents)) {
    throw new BookIsleMathError(
      'PAYER_SUM_MISMATCH',
      `Sum of payers (${payerSum}) must equal totalCents (${input.totalCents})`,
    );
  }

  // Validate participant uniqueness & memberIds
  const participantIds = new Set<string>();
  for (let i = 0; i < input.participants.length; i++) {
    const p = input.participants[i]!;
    assertValidMemberId(p.memberId, `participants[${i}]`);
    if (participantIds.has(p.memberId)) {
      throw new BookIsleMathError(
        'DUPLICATE_MEMBER',
        `Duplicate participant memberId: ${p.memberId}`,
      );
    }
    participantIds.add(p.memberId);
  }

  let participants: SplitParticipant[];
  let remainderCents: Cents;
  let remainderRecipients: string[];

  switch (input.mode) {
    case 'equal': {
      const alloc = allocateByExactWeights(
        input.totalCents,
        input.participants.map((p) => ({ memberId: p.memberId, weight: 1n })),
      );
      participants = alloc.items.map((item) => ({
        memberId: item.memberId,
        amountCents: item.amountCents,
        baseCents: item.baseCents,
        remainderCents: item.remainderCents,
      }));
      remainderCents = alloc.remainderCents;
      remainderRecipients = alloc.remainderRecipients;
      break;
    }

    case 'percentage': {
      let bpsSum = 0n;
      const weights: WeightedAllocationEntry[] = [];
      const bpsList: number[] = [];

      for (let i = 0; i < input.participants.length; i++) {
        const p = input.participants[i]!;
        const bps = p.basisPoints;
        if (typeof bps !== 'number' || !Number.isSafeInteger(bps) || bps < 0 || bps > BASIS_POINTS_TOTAL) {
          throw new BookIsleMathError(
            'INVALID_PERCENTAGE',
            `participants[${i}].basisPoints must be an integer in 0..${BASIS_POINTS_TOTAL}, received: ${String(bps)}`,
          );
        }
        bpsSum += BigInt(bps);
        bpsList.push(bps);
        weights.push({ memberId: p.memberId, weight: BigInt(bps) });
      }

      if (bpsSum !== BigInt(BASIS_POINTS_TOTAL)) {
        throw new BookIsleMathError(
          'PERCENTAGE_SUM_MISMATCH',
          `Sum of basisPoints (${bpsSum}) must equal ${BASIS_POINTS_TOTAL} (100.00%)`,
        );
      }

      const alloc = allocateByExactWeights(input.totalCents, weights);
      participants = alloc.items.map((item, idx) => ({
        memberId: item.memberId,
        amountCents: item.amountCents,
        baseCents: item.baseCents,
        remainderCents: item.remainderCents,
        basisPoints: bpsList[idx]!,
      }));
      remainderCents = alloc.remainderCents;
      remainderRecipients = alloc.remainderRecipients;
      break;
    }

    case 'shares': {
      let sharesSum = 0n;
      const weights: WeightedAllocationEntry[] = [];
      const sharesList: number[] = [];

      for (let i = 0; i < input.participants.length; i++) {
        const p = input.participants[i]!;
        const s = p.shares;
        if (typeof s !== 'number' || !Number.isSafeInteger(s) || s < 0) {
          throw new BookIsleMathError(
            'INVALID_SHARES',
            `participants[${i}].shares must be a non-negative safe integer, received: ${String(s)}`,
          );
        }
        sharesSum += BigInt(s);
        sharesList.push(s);
        weights.push({ memberId: p.memberId, weight: BigInt(s) });
      }

      if (sharesSum <= 0n) {
        throw new BookIsleMathError(
          'ZERO_TOTAL_SHARES',
          'Sum of participant shares must be strictly positive (> 0)',
        );
      }

      const alloc = allocateByExactWeights(input.totalCents, weights);
      participants = alloc.items.map((item, idx) => ({
        memberId: item.memberId,
        amountCents: item.amountCents,
        baseCents: item.baseCents,
        remainderCents: item.remainderCents,
        shares: sharesList[idx]!,
      }));
      remainderCents = alloc.remainderCents;
      remainderRecipients = alloc.remainderRecipients;
      break;
    }

    case 'exact': {
      let exactSum = 0n;
      const built: SplitParticipant[] = [];

      for (let i = 0; i < input.participants.length; i++) {
        const p = input.participants[i]!;
        assertNonNegativeCents(p.exactCents, `participants[${i}].exactCents`);
        exactSum += BigInt(p.exactCents);
        built.push({
          memberId: p.memberId,
          amountCents: p.exactCents,
          baseCents: p.exactCents,
          remainderCents: 0,
        });
      }

      if (exactSum !== BigInt(input.totalCents)) {
        throw new BookIsleMathError(
          'PARTICIPANT_SUM_MISMATCH',
          `Sum of exactCents (${exactSum}) must equal totalCents (${input.totalCents})`,
        );
      }

      participants = built;
      remainderCents = 0;
      remainderRecipients = [];
      break;
    }
  }

  // Compute exact per-member deltas across the union of payers & participants
  const shareMap = new Map<string, Cents>();
  for (const p of participants) {
    shareMap.set(p.memberId, p.amountCents);
  }

  const allMemberIds = Array.from(new Set([...payerMap.keys(), ...shareMap.keys()])).sort(
    compareIds,
  );

  let deltaSum = 0n;
  const deltas: SplitMemberDelta[] = allMemberIds.map((memberId) => {
    const paidCents = payerMap.get(memberId) ?? 0;
    const shareCents = shareMap.get(memberId) ?? 0;
    const deltaBig =
      input.direction === 'expense'
        ? BigInt(paidCents) - BigInt(shareCents)
        : BigInt(shareCents) - BigInt(paidCents);
    deltaSum += deltaBig;
    return {
      memberId,
      paidCents,
      shareCents,
      deltaCents: bigIntToSafeCents(deltaBig, `deltaCents(${memberId})`),
    };
  });

  const result: SplitResult = {
    direction: input.direction,
    mode: input.mode,
    totalCents: input.totalCents,
    payers: normalizedPayers,
    participants,
    deltas,
    remainderCents,
    remainderRecipients,
    zeroSumCheck: bigIntToSafeCents(deltaSum, 'zeroSumCheck'),
  };

  assertValidSplitResult(result);
  return result;
}

/**
 * Calculates a proportional AA refund split linked to an original AA split bill.
 *
 * - Reverses the direction of `originalSplit` (`expense` -> `income`, `income` -> `expense`).
 * - Allocates `refundCents` proportionally to `originalSplit.participants` (`shares = p.amountCents`)
 *   via exact BigInt rational arithmetic + Largest Remainder Method.
 * - For a full refund (`refundCents === originalSplit.totalCents`), every participant receives back
 *   their EXACT original `amountCents` with zero remainder!
 * - If `receivers` is omitted, defaults to proportional allocation across `originalSplit.payers`.
 */
export function calculateProportionalRefundSplit(
  input: ProportionalRefundSplitInput,
): SplitResult {
  assertValidSplitResult(input.originalSplit);
  assertPositiveCents(input.refundCents, 'refundCents');

  if (!input.allowExceedOriginal && input.refundCents > input.originalSplit.totalCents) {
    throw new BookIsleMathError(
      'REFUND_EXCEEDS_ORIGINAL',
      `refundCents (${input.refundCents}) cannot exceed originalSplit.totalCents (${input.originalSplit.totalCents})`,
    );
  }

  const refundDirection: SplitDirection =
    input.originalSplit.direction === 'expense' ? 'income' : 'expense';

  let receivers: SplitPayer[];
  if (input.receivers !== undefined) {
    receivers = input.receivers.map((r) => ({
      memberId: r.memberId,
      amountCents: r.amountCents,
    }));
  } else {
    const receiverAlloc = allocateByExactWeights(
      input.refundCents,
      input.originalSplit.payers.map((p) => ({
        memberId: p.memberId,
        weight: BigInt(p.amountCents),
      })),
    );
    receivers = receiverAlloc.items.map((item) => ({
      memberId: item.memberId,
      amountCents: item.amountCents,
    }));
  }

  return calculateSplit({
    direction: refundDirection,
    totalCents: input.refundCents,
    mode: 'shares',
    payers: receivers,
    participants: input.originalSplit.participants.map((p) => ({
      memberId: p.memberId,
      shares: p.amountCents,
    })),
  });
}
