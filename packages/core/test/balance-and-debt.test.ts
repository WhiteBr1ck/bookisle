import { describe, expect, it } from 'vitest';
import {
  BookIsleMathError,
  calculateSplit,
  computeLedgerBalances,
  computeMemberTrace,
  computePairwiseDebts,
  simplifyDebts,
  simplifyDebtsDetailed,
  type SettlementLike,
  type SplitTransactionLike,
} from '../src/index.js';

function makeExpenseTx(
  id: string,
  occurredAt: string,
  note: string,
  payerId: string,
  totalCents: number,
  participantIds: string[],
): SplitTransactionLike {
  const split = calculateSplit({
    direction: 'expense',
    totalCents,
    mode: 'equal',
    payers: [{ memberId: payerId, amountCents: totalCents }],
    participants: participantIds.map((memberId) => ({ memberId })),
  });
  return {
    id,
    type: 'expense',
    amountCents: totalCents,
    occurredAt,
    note,
    isSplit: true,
    splitMode: 'equal',
    splitResult: split,
  };
}

describe('balance, pairwise debts, member trace & debt simplification', () => {
  it('computes balances, pairwise debts, partial/full settlements, and exact member trace', () => {
    const txs: SplitTransactionLike[] = [
      // Personal non-AA transaction — must be ignored by AA calculations
      {
        id: 'tx-personal',
        type: 'expense',
        amountCents: 50_000,
        occurredAt: '2026-05-01T08:00:00Z',
        note: 'Personal coffee',
        isSplit: false,
      },
      // Bill 1: Alice pays ¥100 split equally among Alice, Bob, Carol -> Alice +6666, Bob -3333, Carol -3333
      makeExpenseTx('tx-1', '2026-05-01T12:00:00Z', '午餐', 'alice', 10_000, ['alice', 'bob', 'carol']),
      // Bill 2: Bob pays ¥60 split equally among Alice, Bob -> Alice -3000, Bob +3000
      makeExpenseTx('tx-2', '2026-05-01T18:00:00Z', '打车', 'bob', 6_000, ['alice', 'bob']),
    ];

    // Partial settlement: Carol pays Alice ¥10.00 (1000 cents)
    const settlements: SettlementLike[] = [
      {
        id: 'st-1',
        fromMemberId: 'carol',
        toMemberId: 'alice',
        amountCents: 1_000,
        settledAt: '2026-05-02T09:00:00Z',
        note: '先还10块',
      },
    ];

    const summary = computeLedgerBalances(txs, settlements, [
      { id: 'alice', displayName: 'Alice' },
      { id: 'bob', displayName: 'Bob' },
      { id: 'carol', displayName: 'Carol' },
      { id: 'dave', displayName: 'Dave (未参与)' },
    ]);

    expect(summary.balanced).toBe(true);
    expect(summary.zeroSumCheckCents).toBe(0);

    // Expected net balances:
    // Alice: +6666 - 3000 - 1000 = +2666
    // Bob:   -3333 + 3000        = -333
    // Carol: -3333 + 1000        = -2333
    // Dave:  0
    const netById = Object.fromEntries(summary.members.map((m) => [m.memberId, m.netBalanceCents]));
    expect(netById).toEqual({
      alice: 2666,
      bob: -333,
      carol: -2333,
      dave: 0,
    });
    expect(summary.totalReceivableCents).toBe(2666);
    expect(summary.totalPayableCents).toBe(2666);

    // Pairwise debts:
    // Bill 1: bob -> alice 3333, carol -> alice 3333
    // Bill 2: alice -> bob 3000  => bilateral net: bob -> alice 333
    // Settlement: carol paid alice 1000 => carol -> alice 2333
    const pairwise = computePairwiseDebts(txs, settlements);
    expect(pairwise).toEqual([
      { fromMemberId: 'carol', toMemberId: 'alice', amountCents: 2333 },
      { fromMemberId: 'bob', toMemberId: 'alice', amountCents: 333 },
    ]);

    // Member trace for Alice must add up step-by-step to +2666
    const aliceTrace = computeMemberTrace('alice', txs, settlements);
    expect(aliceTrace.items).toHaveLength(3);
    expect(aliceTrace.items.map((i) => i.deltaCents)).toEqual([6666, -3000, -1000]);
    expect(aliceTrace.items.map((i) => i.runningBalanceCents)).toEqual([6666, 3666, 2666]);
    expect(aliceTrace.items[0]!.remainderCents).toBe(1);
    expect(aliceTrace.finalBalanceCents).toBe(2666);

    // Verify every member's trace final balance strictly matches summary
    for (const m of summary.members) {
      const trace = computeMemberTrace(m.memberId, txs, settlements);
      expect(trace.finalBalanceCents).toBe(m.netBalanceCents);
    }

    // Apply simplified debts as full settlements -> everyone hits exact 0
    const simplified = simplifyDebts(summary.members);
    const fullSettlements: SettlementLike[] = [
      ...settlements,
      ...simplified.map((e, idx) => ({
        id: `st-final-${idx}`,
        fromMemberId: e.fromMemberId,
        toMemberId: e.toMemberId,
        amountCents: e.amountCents,
        settledAt: '2026-05-03T10:00:00Z',
      })),
    ];

    const finalSummary = computeLedgerBalances(txs, fullSettlements);
    expect(finalSummary.totalReceivableCents).toBe(0);
    expect(finalSummary.members.every((m) => m.netBalanceCents === 0)).toBe(true);
  });

  describe('debt simplification optimality & edge cases', () => {
    it('cancels a 3-cycle completely (pairwise has 3 edges, simplified has 0)', () => {
      // A -> B 5000 (B pays 10000 for A & B), B -> C 5000 (C pays 10000 for B & C), C -> A 5000 (A pays 10000 for C & A)
      const txs = [
        makeExpenseTx('t1', '2026-05-01', 'b1', 'b', 10_000, ['a', 'b']),
        makeExpenseTx('t2', '2026-05-02', 'b2', 'c', 10_000, ['b', 'c']),
        makeExpenseTx('t3', '2026-05-03', 'b3', 'a', 10_000, ['c', 'a']),
      ];

      const pairwise = computePairwiseDebts(txs, []);
      expect(pairwise).toHaveLength(3);

      const balances = computeLedgerBalances(txs, []);
      const simplified = simplifyDebtsDetailed(balances.members);
      expect(simplified.edges).toEqual([]);
      expect(simplified.algorithm).toBe('empty');
      expect(simplified.totalFlowCents).toBe(0);
    });

    it('collapses a transitive chain A -> B -> C from 2 edges to 1 edge', () => {
      const txs = [
        makeExpenseTx('t1', '2026-05-01', 'b1', 'b', 10_000, ['a', 'b']), // a -> b 5000
        makeExpenseTx('t2', '2026-05-02', 'b2', 'c', 10_000, ['b', 'c']), // b -> c 5000
      ];

      expect(computePairwiseDebts(txs, [])).toHaveLength(2);
      const balances = computeLedgerBalances(txs, []);
      expect(simplifyDebts(balances.members)).toEqual([
        { fromMemberId: 'a', toMemberId: 'c', amountCents: 5_000 },
      ]);
    });

    it('finds exact 2-transfer optimum for a 4-person 2-pair partition', () => {
      const result = simplifyDebtsDetailed([
        { memberId: 'a', netBalanceCents: 5000 },
        { memberId: 'b', netBalanceCents: -5000 },
        { memberId: 'c', netBalanceCents: 3000 },
        { memberId: 'd', netBalanceCents: -3000 },
      ]);

      expect(result.edges).toHaveLength(2);
      expect(result.zeroSumGroupCount).toBe(2);
      expect(result.totalFlowCents).toBe(8000);
    });

    it('beats naive greedy on a 6-person two-subgroup exact partition (4 transfers vs greedy 5)', () => {
      // Group 1: {+10, -4, -6} -> 2 transfers
      // Group 2: {+20, -7, -13} -> 2 transfers
      // Note: Naive largest-creditor (+20) vs largest-debtor (-13) leaves +7,
      // then +10 vs -7 leaves +3, +7 vs -6 leaves +1... producing 5 transfers!
      // Exact zero-sum subset DP MUST find 2 disjoint groups => exactly 4 transfers!
      const result = simplifyDebtsDetailed([
        { memberId: 'c1', netBalanceCents: 1000 },
        { memberId: 'd1', netBalanceCents: -400 },
        { memberId: 'd2', netBalanceCents: -600 },
        { memberId: 'c2', netBalanceCents: 2000 },
        { memberId: 'd3', netBalanceCents: -700 },
        { memberId: 'd4', netBalanceCents: -1300 },
      ]);

      expect(result.algorithm).toBe('exact_subset_dp');
      expect(result.zeroSumGroupCount).toBe(2);
      expect(result.edges).toHaveLength(4);
      expect(result.totalFlowCents).toBe(3000);
    });

    it('solves 14 active members via exact DP into 4 disjoint subgroups (10 transfers)', () => {
      // 4 disjoint non-pair zero-sum subgroups of sizes 3, 3, 4, 4 (total 14 members):
      // G1: +101, -40, -61
      // G2: +203, -90, -113
      // G3: +300, +150, -210, -240
      // G4: +500, +250, -330, -420
      const balances = [
        { memberId: 'm01', netBalanceCents: 101 },
        { memberId: 'm02', netBalanceCents: -40 },
        { memberId: 'm03', netBalanceCents: -61 },
        { memberId: 'm04', netBalanceCents: 203 },
        { memberId: 'm05', netBalanceCents: -90 },
        { memberId: 'm06', netBalanceCents: -113 },
        { memberId: 'm07', netBalanceCents: 300 },
        { memberId: 'm08', netBalanceCents: 150 },
        { memberId: 'm09', netBalanceCents: -210 },
        { memberId: 'm10', netBalanceCents: -240 },
        { memberId: 'm11', netBalanceCents: 500 },
        { memberId: 'm12', netBalanceCents: 250 },
        { memberId: 'm13', netBalanceCents: -330 },
        { memberId: 'm14', netBalanceCents: -420 },
      ];

      const result = simplifyDebtsDetailed(balances);
      expect(result.algorithm).toBe('exact_subset_dp');
      expect(result.zeroSumGroupCount).toBeGreaterThanOrEqual(4);
      expect(result.edges.length).toBeLessThanOrEqual(10);
      expect(result.totalFlowCents).toBe(101 + 203 + 300 + 150 + 500 + 250);
    });

    it('falls back cleanly to greedy for >14 non-pair active members and zeros every balance', () => {
      // 18 active members, no exact opposite pairs
      const positives = [1001, 1003, 1007, 1009, 1013, 1019, 1021, 1031, 1033];
      const totalPos = positives.reduce((a, b) => a + b, 0);
      const negBase = [900, 910, 920, 930, 940, 950, 960, 970];
      const lastNeg = totalPos - negBase.reduce((a, b) => a + b, 0);
      const negatives = [...negBase, lastNeg].map((x) => -x);

      const balances = [
        ...positives.map((v, i) => ({ memberId: `cred_${i}`, netBalanceCents: v })),
        ...negatives.map((v, i) => ({ memberId: `debt_${i}`, netBalanceCents: v })),
      ];

      const result = simplifyDebtsDetailed(balances);
      expect(result.algorithm).toBe('greedy');
      expect(result.activeMemberCount).toBe(18);
      expect(result.edges.length).toBeLessThanOrEqual(17);
      expect(result.totalFlowCents).toBe(totalPos);
    });

    it('rejects non-zero-sum balances and self-settlements', () => {
      expect(() =>
        simplifyDebts([
          { memberId: 'a', netBalanceCents: 100 },
          { memberId: 'b', netBalanceCents: -99 },
        ]),
      ).toThrow(BookIsleMathError);

      expect(() =>
        computeLedgerBalances(
          [],
          [
            {
              id: 'bad-st',
              fromMemberId: 'a',
              toMemberId: 'a',
              amountCents: 100,
              settledAt: '2026-05-01',
            },
          ],
        ),
      ).toThrow(BookIsleMathError);
    });
  });
});
