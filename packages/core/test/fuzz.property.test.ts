import { describe, expect, it } from 'vitest';
import {
  BASIS_POINTS_TOTAL,
  calculateProportionalRefundSplit,
  calculateSplit,
  computeLedgerBalances,
  computeMemberTrace,
  computePairwiseDebts,
  simplifyDebtsDetailed,
  type SettlementLike,
  type SplitDirection,
  type SplitMode,
  type SplitParticipantInput,
  type SplitPayer,
  type SplitTransactionLike,
} from '../src/index.js';

/** Deterministic seeded PRNG (Mulberry32) for reproducible property-based fuzzing. */
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function pickSubset<T>(rng: () => number, items: readonly T[], count: number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = tmp;
  }
  return copy.slice(0, count);
}

/** Partition a positive integer `total` into `k` non-negative integer parts summing strictly to `total`. */
function randomIntegerPartition(rng: () => number, total: number, k: number): number[] {
  if (k === 1) {
    return [total];
  }
  const cuts: number[] = [];
  for (let i = 0; i < k - 1; i++) {
    cuts.push(randInt(rng, 0, total));
  }
  cuts.sort((a, b) => a - b);
  const parts: number[] = [];
  let prev = 0;
  for (const cut of cuts) {
    parts.push(cut - prev);
    prev = cut;
  }
  parts.push(total - prev);
  return parts;
}

describe('property-based fuzz tests (strict conservation & debt zeroing)', () => {
  it('conserves every single cent across 1,500 randomized split scenarios', () => {
    const rng = createRng(20260501);
    const modes: SplitMode[] = ['equal', 'percentage', 'shares', 'exact'];
    const directions: SplitDirection[] = ['expense', 'income'];
    const memberPool = Array.from({ length: 15 }, (_, i) => `member_${String(i + 1).padStart(2, '0')}`);

    for (let trial = 0; trial < 1_500; trial++) {
      const mode = modes[trial % modes.length]!;
      const direction = directions[randInt(rng, 0, 1)]!;
      const totalCents =
        trial % 20 === 0
          ? randInt(rng, 1, 13) // Stress tiny totals (1..13 cents)
          : randInt(rng, 1, 50_000_000);

      const payerCount = randInt(rng, 1, 6);
      const participantCount = randInt(rng, 1, 12);

      const payerIds = pickSubset(rng, memberPool, payerCount);
      const payerAmounts = randomIntegerPartition(rng, totalCents, payerCount);
      const payers: SplitPayer[] = payerIds.map((memberId, idx) => ({
        memberId,
        amountCents: payerAmounts[idx]!,
      }));

      const participantIds = pickSubset(rng, memberPool, participantCount);
      let participants: SplitParticipantInput[];

      if (mode === 'equal') {
        participants = participantIds.map((memberId) => ({ memberId }));
      } else if (mode === 'percentage') {
        const bpsParts = randomIntegerPartition(rng, BASIS_POINTS_TOTAL, participantCount);
        participants = participantIds.map((memberId, idx) => ({
          memberId,
          basisPoints: bpsParts[idx]!,
        }));
      } else if (mode === 'shares') {
        const shares = participantIds.map(() => randInt(rng, 0, 100));
        if (shares.every((s) => s === 0)) {
          shares[0] = 1;
        }
        participants = participantIds.map((memberId, idx) => ({
          memberId,
          shares: shares[idx]!,
        }));
      } else {
        const exactParts = randomIntegerPartition(rng, totalCents, participantCount);
        participants = participantIds.map((memberId, idx) => ({
          memberId,
          exactCents: exactParts[idx]!,
        }));
      }

      const result = calculateSplit({
        direction,
        totalCents,
        mode,
        payers,
        participants,
      });

      // Strict conservation assertions
      const sumPayers = result.payers.reduce((acc, p) => acc + p.amountCents, 0);
      const sumShares = result.participants.reduce((acc, p) => acc + p.amountCents, 0);
      const sumDeltas = result.deltas.reduce((acc, d) => acc + d.deltaCents, 0);

      expect(sumPayers).toBe(totalCents);
      expect(sumShares).toBe(totalCents);
      expect(sumDeltas).toBe(0);
      expect(result.zeroSumCheck).toBe(0);
      expect(result.remainderRecipients.length).toBe(result.remainderCents);

      // Verify determinism: shuffling participant input order produces identical per-member amounts & deltas
      const reversed = calculateSplit({
        direction,
        totalCents,
        mode,
        payers: [...payers].reverse(),
        participants: [...participants].reverse(),
      });
      expect(reversed.remainderCents).toBe(result.remainderCents);
      expect(reversed.remainderRecipients).toEqual(result.remainderRecipients);
      expect(reversed.deltas).toEqual(result.deltas);
    }
  });

  it('maintains exact balance, pairwise, trace, and debt-simplification invariants across 500 full ledgers', () => {
    const rng = createRng(99887766);
    const modes: SplitMode[] = ['equal', 'percentage', 'shares', 'exact'];

    for (let ledgerIdx = 0; ledgerIdx < 500; ledgerIdx++) {
      // Mix small groups (3..12 -> exact DP) and large groups (16..20 -> greedy fallback)
      const memberCount = ledgerIdx % 10 === 0 ? randInt(rng, 16, 20) : randInt(rng, 3, 12);
      const members = Array.from({ length: memberCount }, (_, i) => ({
        id: `u_${String(i + 1).padStart(2, '0')}`,
        displayName: `User ${i + 1}`,
      }));
      const memberIds = members.map((m) => m.id);

      const txCount = randInt(rng, 4, 18);
      const transactions: SplitTransactionLike[] = [];

      for (let t = 0; t < txCount; t++) {
        const day = String(randInt(rng, 1, 28)).padStart(2, '0');
        const hour = String(randInt(rng, 0, 23)).padStart(2, '0');
        const occurredAt = `2026-05-${day}T${hour}:00:00Z`;

        // Include occasional non-split personal transactions
        if (rng() < 0.15) {
          transactions.push({
            id: `tx_${ledgerIdx}_${t}`,
            type: 'expense',
            amountCents: randInt(rng, 100, 100_000),
            occurredAt,
            isSplit: false,
          });
          continue;
        }

        // Occasionally generate a proportional refund linked to a prior split transaction
        const priorSplits = transactions.filter((x) => x.isSplit && x.splitResult);
        if (priorSplits.length > 0 && rng() < 0.15) {
          const orig = priorSplits[randInt(rng, 0, priorSplits.length - 1)]!;
          const refundCents = randInt(rng, 1, orig.amountCents);
          const refundSplit = calculateProportionalRefundSplit({
            originalSplit: orig.splitResult!,
            refundCents,
          });
          transactions.push({
            id: `tx_${ledgerIdx}_${t}`,
            type: 'refund',
            amountCents: refundCents,
            occurredAt,
            isSplit: true,
            splitMode: refundSplit.mode,
            splitResult: refundSplit,
          });
          continue;
        }

        const mode = modes[randInt(rng, 0, modes.length - 1)]!;
        const direction: SplitDirection = rng() < 0.85 ? 'expense' : 'income';
        const totalCents = randInt(rng, 1, 500_000);

        const pCount = randInt(rng, 1, Math.min(4, memberCount));
        const pIds = pickSubset(rng, memberIds, pCount);
        const pAmts = randomIntegerPartition(rng, totalCents, pCount);
        const payers = pIds.map((memberId, i) => ({ memberId, amountCents: pAmts[i]! }));

        const partCount = randInt(rng, 1, memberCount);
        const partIds = pickSubset(rng, memberIds, partCount);
        let participants: SplitParticipantInput[];

        if (mode === 'equal') {
          participants = partIds.map((memberId) => ({ memberId }));
        } else if (mode === 'percentage') {
          const bps = randomIntegerPartition(rng, BASIS_POINTS_TOTAL, partCount);
          participants = partIds.map((memberId, i) => ({ memberId, basisPoints: bps[i]! }));
        } else if (mode === 'shares') {
          const weights = partIds.map(() => randInt(rng, 1, 20));
          participants = partIds.map((memberId, i) => ({ memberId, shares: weights[i]! }));
        } else {
          const exacts = randomIntegerPartition(rng, totalCents, partCount);
          participants = partIds.map((memberId, i) => ({ memberId, exactCents: exacts[i]! }));
        }

        const splitResult = calculateSplit({
          direction,
          totalCents,
          mode,
          payers,
          participants,
        });

        transactions.push({
          id: `tx_${ledgerIdx}_${t}`,
          type: direction === 'expense' ? 'expense' : 'income',
          amountCents: totalCents,
          occurredAt,
          isSplit: true,
          splitMode: mode,
          splitResult,
        });
      }

      // Generate 0..5 random partial settlements
      const settlements: SettlementLike[] = [];
      const stCount = randInt(rng, 0, 5);
      for (let s = 0; s < stCount; s++) {
        const pair = pickSubset(rng, memberIds, 2);
        settlements.push({
          id: `st_${ledgerIdx}_${s}`,
          fromMemberId: pair[0]!,
          toMemberId: pair[1]!,
          amountCents: randInt(rng, 1, 50_000),
          settledAt: `2026-05-29T0${s}:00:00Z`,
        });
      }

      // 1. Balance summary check
      const summary = computeLedgerBalances(transactions, settlements, members);
      expect(summary.balanced).toBe(true);
      expect(summary.zeroSumCheckCents).toBe(0);
      expect(summary.totalReceivableCents).toBe(summary.totalPayableCents);

      // 2. Pairwise debts check (internally asserts pairwise net === ledger net)
      const pairwise = computePairwiseDebts(transactions, settlements);
      expect(pairwise.every((e) => e.amountCents > 0 && e.fromMemberId !== e.toMemberId)).toBe(true);

      // 3. Member trace check: every member's trace MUST equal their exact ledger balance
      for (const m of summary.members) {
        const trace = computeMemberTrace(m.memberId, transactions, settlements);
        expect(trace.finalBalanceCents).toBe(m.netBalanceCents);
      }

      // 4. Debt simplification check: applying all simplified edges as settlements zeroes EVERYONE
      const simplified = simplifyDebtsDetailed(summary.members);
      expect(simplified.totalFlowCents).toBe(summary.totalReceivableCents);

      const postSettlements: SettlementLike[] = [
        ...settlements,
        ...simplified.edges.map((edge, idx) => ({
          id: `close_${ledgerIdx}_${idx}`,
          fromMemberId: edge.fromMemberId,
          toMemberId: edge.toMemberId,
          amountCents: edge.amountCents,
          settledAt: '2026-05-30T12:00:00Z',
        })),
      ];

      const closed = computeLedgerBalances(transactions, postSettlements, members);
      expect(closed.balanced).toBe(true);
      expect(closed.totalReceivableCents).toBe(0);
      expect(closed.totalPayableCents).toBe(0);
      for (const m of closed.members) {
        expect(m.netBalanceCents).toBe(0);
      }
    }
  });
});
