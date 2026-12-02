import { describe, expect, it } from 'vitest';
import {
  BookIsleMathError,
  calculateProportionalRefundSplit,
  calculateSplit,
  computeLedgerBalances,
} from '../src/index.js';

describe('split: zero-error AA split engine', () => {
  describe('equal mode & Largest Remainder transparency', () => {
    it('splits ¥100.00 equally among 3 members with deterministic ¥0.01 remainder', () => {
      // Deliberately pass unsorted participants to verify deterministic memberId tie-breaking
      const res = calculateSplit({
        direction: 'expense',
        totalCents: 10_000,
        mode: 'equal',
        payers: [{ memberId: 'bob', amountCents: 10_000 }],
        participants: [
          { memberId: 'carol' },
          { memberId: 'bob' },
          { memberId: 'alice' },
        ],
      });

      expect(res.remainderCents).toBe(1);
      expect(res.remainderRecipients).toEqual(['alice']);
      expect(res.zeroSumCheck).toBe(0);

      const byId = Object.fromEntries(res.participants.map((p) => [p.memberId, p]));
      expect(byId['alice']).toEqual({
        memberId: 'alice',
        baseCents: 3333,
        remainderCents: 1,
        amountCents: 3334,
      });
      expect(byId['bob']).toEqual({
        memberId: 'bob',
        baseCents: 3333,
        remainderCents: 0,
        amountCents: 3333,
      });
      expect(byId['carol']).toEqual({
        memberId: 'carol',
        baseCents: 3333,
        remainderCents: 0,
        amountCents: 3333,
      });

      const deltaMap = Object.fromEntries(res.deltas.map((d) => [d.memberId, d.deltaCents]));
      expect(deltaMap).toEqual({
        alice: -3334,
        bob: 6667,
        carol: -3333,
      });
    });

    it('splits 1 cent across 3 members without losing or duplicating the cent', () => {
      const res = calculateSplit({
        direction: 'expense',
        totalCents: 1,
        mode: 'equal',
        payers: [{ memberId: 'charlie', amountCents: 1 }],
        participants: [{ memberId: 'charlie' }, { memberId: 'bob' }, { memberId: 'alice' }],
      });

      expect(res.remainderCents).toBe(1);
      expect(res.remainderRecipients).toEqual(['alice']);
      expect(res.participants.map((p) => [p.memberId, p.amountCents])).toEqual([
        ['charlie', 0],
        ['bob', 0],
        ['alice', 1],
      ]);
      expect(res.deltas).toEqual([
        { memberId: 'alice', paidCents: 0, shareCents: 1, deltaCents: -1 },
        { memberId: 'bob', paidCents: 0, shareCents: 0, deltaCents: 0 },
        { memberId: 'charlie', paidCents: 1, shareCents: 0, deltaCents: 1 },
      ]);
    });

    it('splits 2 cents across 3 members awarding 1 cent each to top 2 lexicographical IDs', () => {
      const res = calculateSplit({
        direction: 'expense',
        totalCents: 2,
        mode: 'equal',
        payers: [{ memberId: 'm3', amountCents: 2 }],
        participants: [{ memberId: 'm3' }, { memberId: 'm2' }, { memberId: 'm1' }],
      });

      expect(res.remainderCents).toBe(2);
      expect(res.remainderRecipients).toEqual(['m1', 'm2']);
      expect(res.zeroSumCheck).toBe(0);
    });

    it('handles multi-payer uneven expense cleanly', () => {
      // Alice paid ¥60.00, Bob paid ¥40.00; split 3 ways among Alice, Bob, Carol
      const res = calculateSplit({
        direction: 'expense',
        totalCents: 10_000,
        mode: 'equal',
        payers: [
          { memberId: 'alice', amountCents: 6_000 },
          { memberId: 'bob', amountCents: 4_000 },
        ],
        participants: [{ memberId: 'alice' }, { memberId: 'bob' }, { memberId: 'carol' }],
      });

      expect(res.deltas).toEqual([
        { memberId: 'alice', paidCents: 6000, shareCents: 3334, deltaCents: 2666 },
        { memberId: 'bob', paidCents: 4000, shareCents: 3333, deltaCents: 667 },
        { memberId: 'carol', paidCents: 0, shareCents: 3333, deltaCents: -3333 },
      ]);
      expect(res.zeroSumCheck).toBe(0);
    });

    it('supports a payer who is not a participant (paying on behalf of others)', () => {
      const res = calculateSplit({
        direction: 'expense',
        totalCents: 9_000,
        mode: 'equal',
        payers: [{ memberId: 'alice', amountCents: 9_000 }],
        participants: [{ memberId: 'bob' }, { memberId: 'carol' }],
      });

      expect(res.deltas).toEqual([
        { memberId: 'alice', paidCents: 9000, shareCents: 0, deltaCents: 9000 },
        { memberId: 'bob', paidCents: 0, shareCents: 4500, deltaCents: -4500 },
        { memberId: 'carol', paidCents: 0, shareCents: 4500, deltaCents: -4500 },
      ]);
    });
  });

  describe('percentage mode (basis points 0..10000)', () => {
    it('awards remainder cent strictly by largest exact remainder before memberId tie-break', () => {
      // zoe has 33.34% (remainder 3400/10000) > alice & bob 33.33% (remainder 3300/10000)
      const res = calculateSplit({
        direction: 'expense',
        totalCents: 100,
        mode: 'percentage',
        payers: [{ memberId: 'alice', amountCents: 100 }],
        participants: [
          { memberId: 'alice', basisPoints: 3333 },
          { memberId: 'bob', basisPoints: 3333 },
          { memberId: 'zoe', basisPoints: 3334 },
        ],
      });

      expect(res.remainderCents).toBe(1);
      expect(res.remainderRecipients).toEqual(['zoe']);
      const map = Object.fromEntries(res.participants.map((p) => [p.memberId, p.amountCents]));
      expect(map).toEqual({ alice: 33, bob: 33, zoe: 34 });
    });

    it('never awards remainder cents to a 0% participant', () => {
      const res = calculateSplit({
        direction: 'expense',
        totalCents: 1,
        mode: 'percentage',
        payers: [{ memberId: 'bob', amountCents: 1 }],
        participants: [
          { memberId: 'aaa', basisPoints: 0 },
          { memberId: 'bob', basisPoints: 5000 },
          { memberId: 'carol', basisPoints: 5000 },
        ],
      });

      expect(res.remainderRecipients).toEqual(['bob']);
      const map = Object.fromEntries(res.participants.map((p) => [p.memberId, p.amountCents]));
      expect(map).toEqual({ aaa: 0, bob: 1, carol: 0 });
    });

    it('rejects basisPoints that do not sum to 10000', () => {
      expect(() =>
        calculateSplit({
          direction: 'expense',
          totalCents: 1000,
          mode: 'percentage',
          payers: [{ memberId: 'a', amountCents: 1000 }],
          participants: [
            { memberId: 'a', basisPoints: 5000 },
            { memberId: 'b', basisPoints: 4999 },
          ],
        }),
      ).toThrow(BookIsleMathError);
    });
  });

  describe('shares mode (exact BigInt rational arithmetic)', () => {
    it('splits prime totals across prime shares accurately', () => {
      // 999983 cents across shares [7, 11, 13] (sum = 31)
      const res = calculateSplit({
        direction: 'expense',
        totalCents: 999_983,
        mode: 'shares',
        payers: [{ memberId: 'm1', amountCents: 999_983 }],
        participants: [
          { memberId: 'm1', shares: 7 },
          { memberId: 'm2', shares: 11 },
          { memberId: 'm3', shares: 13 },
        ],
      });

      // Exact BigInt check:
      // 999983 * 7 = 6999881 = 225802 * 31 + 19
      // 999983 * 11 = 10999813 = 354832 * 31 + 21
      // 999983 * 13 = 12999779 = 419347 * 31 + 22
      // sum(base) = 999981, remainder = 2 -> m3 (22) and m2 (21)
      expect(res.remainderCents).toBe(2);
      expect(res.remainderRecipients).toEqual(['m3', 'm2']);
      expect(res.participants.map((p) => p.amountCents)).toEqual([225_802, 354_833, 419_348]);
      expect(res.zeroSumCheck).toBe(0);
    });

    it('handles huge totals * huge shares without JS float overflow', () => {
      // total * share > Number.MAX_SAFE_INTEGER (~9e15) — BigInt keeps it 100% exact!
      const totalCents = 100_000_000_007; // ~1 billion yuan + 7 cents
      const res = calculateSplit({
        direction: 'expense',
        totalCents,
        mode: 'shares',
        payers: [{ memberId: 'a', amountCents: totalCents }],
        participants: [
          { memberId: 'a', shares: 1_000_000_007 },
          { memberId: 'b', shares: 1_000_000_009 },
        ],
      });

      expect(res.participants[0]!.amountCents + res.participants[1]!.amountCents).toBe(totalCents);
      expect(res.zeroSumCheck).toBe(0);
    });

    it('rejects negative, fractional, or all-zero shares', () => {
      expect(() =>
        calculateSplit({
          direction: 'expense',
          totalCents: 100,
          mode: 'shares',
          payers: [{ memberId: 'a', amountCents: 100 }],
          participants: [
            { memberId: 'a', shares: 0 },
            { memberId: 'b', shares: 0 },
          ],
        }),
      ).toThrow(BookIsleMathError);

      expect(() =>
        calculateSplit({
          direction: 'expense',
          totalCents: 100,
          mode: 'shares',
          payers: [{ memberId: 'a', amountCents: 100 }],
          participants: [
            { memberId: 'a', shares: 1.5 },
            { memberId: 'b', shares: 1 },
          ],
        }),
      ).toThrow(BookIsleMathError);
    });
  });

  describe('exact mode', () => {
    it('accepts exact shares summing to totalCents and rejects mismatch', () => {
      const res = calculateSplit({
        direction: 'expense',
        totalCents: 8_888,
        mode: 'exact',
        payers: [
          { memberId: 'a', amountCents: 5_000 },
          { memberId: 'b', amountCents: 3_888 },
        ],
        participants: [
          { memberId: 'a', exactCents: 3_000 },
          { memberId: 'b', exactCents: 3_000 },
          { memberId: 'c', exactCents: 2_888 },
        ],
      });

      expect(res.remainderCents).toBe(0);
      expect(res.remainderRecipients).toEqual([]);
      expect(res.deltas).toEqual([
        { memberId: 'a', paidCents: 5000, shareCents: 3000, deltaCents: 2000 },
        { memberId: 'b', paidCents: 3888, shareCents: 3000, deltaCents: 888 },
        { memberId: 'c', paidCents: 0, shareCents: 2888, deltaCents: -2888 },
      ]);

      expect(() =>
        calculateSplit({
          direction: 'expense',
          totalCents: 8_888,
          mode: 'exact',
          payers: [{ memberId: 'a', amountCents: 8_888 }],
          participants: [
            { memberId: 'a', exactCents: 4_000 },
            { memberId: 'b', exactCents: 4_887 },
          ],
        }),
      ).toThrow(BookIsleMathError);
    });
  });

  describe('income split & proportional refund split', () => {
    it('computes income split deltas as (entitled - received)', () => {
      // Group rebate ¥100 received by Alice (¥70) and Bob (¥30), shared equally among Alice, Bob, Carol
      const res = calculateSplit({
        direction: 'income',
        totalCents: 10_000,
        mode: 'equal',
        payers: [
          { memberId: 'alice', amountCents: 7_000 },
          { memberId: 'bob', amountCents: 3_000 },
        ],
        participants: [{ memberId: 'alice' }, { memberId: 'bob' }, { memberId: 'carol' }],
      });

      // Entitled: alice 3334, bob 3333, carol 3333
      // Deltas = entitled - received:
      // alice: 3334 - 7000 = -3666 (owes group)
      // bob:   3333 - 3000 = +333  (owed by group)
      // carol: 3333 - 0    = +3333 (owed by group)
      expect(res.deltas).toEqual([
        { memberId: 'alice', paidCents: 7000, shareCents: 3334, deltaCents: -3666 },
        { memberId: 'bob', paidCents: 3000, shareCents: 3333, deltaCents: 333 },
        { memberId: 'carol', paidCents: 0, shareCents: 3333, deltaCents: 3333 },
      ]);
      expect(res.zeroSumCheck).toBe(0);
    });

    it('cancels out an entire multi-payer AA expense on full proportional refund', () => {
      const original = calculateSplit({
        direction: 'expense',
        totalCents: 10_000,
        mode: 'equal',
        payers: [
          { memberId: 'alice', amountCents: 6_000 },
          { memberId: 'bob', amountCents: 4_000 },
        ],
        participants: [{ memberId: 'alice' }, { memberId: 'bob' }, { memberId: 'carol' }],
      });

      const fullRefund = calculateProportionalRefundSplit({
        originalSplit: original,
        refundCents: 10_000,
      });

      expect(fullRefund.direction).toBe('income');
      expect(fullRefund.remainderCents).toBe(0);

      const summary = computeLedgerBalances(
        [
          {
            id: 'tx-1',
            type: 'expense',
            amountCents: 10_000,
            occurredAt: '2026-05-01T12:00:00Z',
            isSplit: true,
            splitMode: original.mode,
            splitResult: original,
          },
          {
            id: 'tx-2',
            type: 'refund',
            amountCents: 10_000,
            occurredAt: '2026-05-02T12:00:00Z',
            isSplit: true,
            splitMode: fullRefund.mode,
            splitResult: fullRefund,
          },
        ],
        [],
      );

      expect(summary.balanced).toBe(true);
      expect(summary.totalReceivableCents).toBe(0);
      expect(summary.members.every((m) => m.netBalanceCents === 0)).toBe(true);
    });

    it('computes partial proportional refund with explicit receiver cleanly', () => {
      const original = calculateSplit({
        direction: 'expense',
        totalCents: 10_000,
        mode: 'equal',
        payers: [{ memberId: 'alice', amountCents: 10_000 }],
        participants: [{ memberId: 'alice' }, { memberId: 'bob' }, { memberId: 'carol' }],
      });

      // Hotel refunds ¥30.00 directly to Alice
      const partialRefund = calculateProportionalRefundSplit({
        originalSplit: original,
        refundCents: 3_000,
        receivers: [{ memberId: 'alice', amountCents: 3_000 }],
      });

      expect(partialRefund.direction).toBe('income');
      expect(partialRefund.participants.map((p) => p.amountCents)).toEqual([1000, 1000, 1000]);

      const summary = computeLedgerBalances(
        [
          {
            id: 'tx-1',
            type: 'expense',
            amountCents: 10_000,
            occurredAt: '2026-05-01T12:00:00Z',
            isSplit: true,
            splitMode: original.mode,
            splitResult: original,
          },
          {
            id: 'tx-2',
            type: 'refund',
            amountCents: 3_000,
            occurredAt: '2026-05-02T12:00:00Z',
            isSplit: true,
            splitMode: partialRefund.mode,
            splitResult: partialRefund,
          },
        ],
        [],
      );

      const nets = Object.fromEntries(summary.members.map((m) => [m.memberId, m.netBalanceCents]));
      expect(nets).toEqual({
        alice: 4666,
        bob: -2333,
        carol: -2333,
      });
    });

    it('rejects refund exceeding original total by default', () => {
      const original = calculateSplit({
        direction: 'expense',
        totalCents: 5_000,
        mode: 'equal',
        payers: [{ memberId: 'a', amountCents: 5_000 }],
        participants: [{ memberId: 'a' }, { memberId: 'b' }],
      });

      expect(() =>
        calculateProportionalRefundSplit({
          originalSplit: original,
          refundCents: 5_001,
        }),
      ).toThrow(BookIsleMathError);
    });
  });

  describe('invalid input rejection', () => {
    it('rejects non-positive total, duplicate members, empty lists, and payer mismatches', () => {
      expect(() =>
        calculateSplit({
          direction: 'expense',
          totalCents: 0,
          mode: 'equal',
          payers: [{ memberId: 'a', amountCents: 0 }],
          participants: [{ memberId: 'a' }],
        }),
      ).toThrow(BookIsleMathError);

      expect(() =>
        calculateSplit({
          direction: 'expense',
          totalCents: -100,
          mode: 'equal',
          payers: [{ memberId: 'a', amountCents: -100 }],
          participants: [{ memberId: 'a' }],
        }),
      ).toThrow(BookIsleMathError);

      expect(() =>
        calculateSplit({
          direction: 'expense',
          totalCents: 100,
          mode: 'equal',
          payers: [
            { memberId: 'a', amountCents: 50 },
            { memberId: 'a', amountCents: 50 },
          ],
          participants: [{ memberId: 'a' }],
        }),
      ).toThrow(BookIsleMathError);

      expect(() =>
        calculateSplit({
          direction: 'expense',
          totalCents: 100,
          mode: 'equal',
          payers: [{ memberId: 'a', amountCents: 99 }],
          participants: [{ memberId: 'a' }],
        }),
      ).toThrow(BookIsleMathError);

      expect(() =>
        calculateSplit({
          direction: 'expense',
          totalCents: 100,
          mode: 'equal',
          payers: [],
          participants: [{ memberId: 'a' }],
        }),
      ).toThrow(BookIsleMathError);
    });
  });
});
