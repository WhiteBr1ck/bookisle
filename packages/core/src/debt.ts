import {
  BookIsleMathError,
  assertPositiveCents,
  assertSafeCents,
  bigIntToSafeCents,
  compareIds,
} from './money.js';
import type {
  DebtEdge,
  DebtSimplificationAlgorithm,
  MemberBalance,
  SimplifyDebtsResult,
} from './types.js';

/** Maximum active non-zero members solved via exact zero-sum subset partitioning DP. */
export const EXACT_SIMPLIFY_MAX_MEMBERS = 14;

export type MemberBalanceInput = Pick<MemberBalance, 'memberId' | 'netBalanceCents'>;

interface ActiveNode {
  memberId: string;
  bal: bigint;
}

function sortDebtEdges(edges: DebtEdge[]): DebtEdge[] {
  return edges.sort((a, b) => {
    if (a.amountCents !== b.amountCents) {
      return b.amountCents - a.amountCents;
    }
    const fromCmp = compareIds(a.fromMemberId, b.fromMemberId);
    if (fromCmp !== 0) {
      return fromCmp;
    }
    return compareIds(a.toMemberId, b.toMemberId);
  });
}

/**
 * Settles a zero-sum group of active nodes using deterministic greedy matching
 * (checking exact-amount pairs first, then largest-debtor to largest-creditor).
 *
 * For a minimal zero-sum subset of size `k`, this always emits exactly `k - 1` transfers.
 */
export function settleZeroSumGroupGreedy(nodes: readonly ActiveNode[]): DebtEdge[] {
  const creditors: { memberId: string; amt: bigint }[] = [];
  const debtors: { memberId: string; amt: bigint }[] = [];

  for (const node of nodes) {
    if (node.bal > 0n) {
      creditors.push({ memberId: node.memberId, amt: node.bal });
    } else if (node.bal < 0n) {
      debtors.push({ memberId: node.memberId, amt: -node.bal });
    }
  }

  const sortDesc = (
    a: { memberId: string; amt: bigint },
    b: { memberId: string; amt: bigint },
  ): number => {
    if (a.amt !== b.amt) {
      return a.amt > b.amt ? -1 : 1;
    }
    return compareIds(a.memberId, b.memberId);
  };

  const edges: DebtEdge[] = [];

  while (creditors.length > 0 && debtors.length > 0) {
    creditors.sort(sortDesc);
    debtors.sort(sortDesc);

    // Opportunistically cancel any exact opposite pair first (strictly reduces transfers for greedy fallback)
    let matchedC = -1;
    let matchedD = -1;
    outer: for (let ci = 0; ci < creditors.length; ci++) {
      const c = creditors[ci]!;
      for (let di = 0; di < debtors.length; di++) {
        if (debtors[di]!.amt === c.amt) {
          matchedC = ci;
          matchedD = di;
          break outer;
        }
      }
    }

    const ci = matchedC !== -1 ? matchedC : 0;
    const di = matchedD !== -1 ? matchedD : 0;
    const creditor = creditors[ci]!;
    const debtor = debtors[di]!;

    const transfer = creditor.amt < debtor.amt ? creditor.amt : debtor.amt;
    edges.push({
      fromMemberId: debtor.memberId,
      toMemberId: creditor.memberId,
      amountCents: bigIntToSafeCents(transfer, 'transferAmountCents'),
    });

    creditor.amt -= transfer;
    debtor.amt -= transfer;

    if (creditor.amt === 0n) {
      creditors.splice(ci, 1);
    }
    if (debtor.amt === 0n) {
      debtors.splice(di, 1);
    }
  }

  if (creditors.length !== 0 || debtors.length !== 0) {
    throw new BookIsleMathError(
      'INVARIANT_VIOLATION',
      'Zero-sum group did not fully settle to zero during greedy matching',
    );
  }

  return edges;
}

/**
 * Extracts exact opposite pairs (`b_i + b_j === 0`) prior to partitioning.
 *
 * Theorem: If there exist two active members with exact opposite balances, there is always
 * an optimal maximum-subset zero-sum partition placing them in their own 2-member subset.
 */
function cancelExactOppositePairs(active: readonly ActiveNode[]): {
  pairEdges: DebtEdge[];
  remaining: ActiveNode[];
  pairGroupCount: number;
} {
  const creditors = active
    .filter((n) => n.bal > 0n)
    .sort((a, b) => (a.bal !== b.bal ? (a.bal > b.bal ? -1 : 1) : compareIds(a.memberId, b.memberId)));
  const debtors = active
    .filter((n) => n.bal < 0n)
    .sort((a, b) => (a.bal !== b.bal ? (a.bal < b.bal ? -1 : 1) : compareIds(a.memberId, b.memberId)));

  const debtorsByAbs = new Map<bigint, ActiveNode[]>();
  for (const d of debtors) {
    const abs = -d.bal;
    const bucket = debtorsByAbs.get(abs);
    if (bucket) {
      bucket.push(d);
    } else {
      debtorsByAbs.set(abs, [d]);
    }
  }

  const matchedIds = new Set<string>();
  const pairEdges: DebtEdge[] = [];
  let pairGroupCount = 0;

  for (const c of creditors) {
    const bucket = debtorsByAbs.get(c.bal);
    if (bucket && bucket.length > 0) {
      const d = bucket.shift()!;
      matchedIds.add(c.memberId);
      matchedIds.add(d.memberId);
      pairEdges.push({
        fromMemberId: d.memberId,
        toMemberId: c.memberId,
        amountCents: bigIntToSafeCents(c.bal, 'pairTransferAmountCents'),
      });
      pairGroupCount += 1;
    }
  }

  const remaining = active
    .filter((n) => !matchedIds.has(n.memberId))
    .sort((a, b) => compareIds(a.memberId, b.memberId));

  return { pairEdges, remaining, pairGroupCount };
}

/**
 * Exact minimum-transfer debt simplification using maximum zero-sum subset partitioning DP.
 * Precondition: `remaining.length <= EXACT_SIMPLIFY_MAX_MEMBERS` and `sum(remaining) === 0n`.
 */
function solveExactZeroSumPartition(remaining: readonly ActiveNode[]): {
  edges: DebtEdge[];
  groupCount: number;
} {
  const m = remaining.length;
  if (m === 0) {
    return { edges: [], groupCount: 0 };
  }

  const totalMasks = 1 << m;
  const fullMask = totalMasks - 1;

  // Step 1: Compute subset sums in O(2^m) with pure BigInt arithmetic
  const subsetSum: bigint[] = new Array<bigint>(totalMasks);
  subsetSum[0] = 0n;
  const zeroMasks: number[] = [];

  for (let mask = 1; mask <= fullMask; mask++) {
    const lsb = mask & -mask;
    const lsbIdx = 31 - Math.clz32(lsb);
    const sum = subsetSum[mask ^ lsb]! + remaining[lsbIdx]!.bal;
    subsetSum[mask] = sum;
    if (sum === 0n) {
      zeroMasks.push(mask);
    }
  }

  // Step 2: Compute dp[mask] = max number of disjoint zero-sum subsets partitioning `mask`
  // Only zero-sum masks are evaluated, and transitions only test minimal zero-sum atoms sharing `lsb`.
  const dp = new Int32Array(totalMasks);
  const choice = new Int32Array(totalMasks);
  const minimalByLsb: number[][] = Array.from({ length: m }, () => []);

  for (let i = 0; i < zeroMasks.length; i++) {
    const mask = zeroMasks[i]!;
    const lsb = mask & -mask;
    const lsbIdx = 31 - Math.clz32(lsb);
    const atoms = minimalByLsb[lsbIdx]!;

    let best = 1;
    let bestAtom = mask;

    for (let j = 0; j < atoms.length; j++) {
      const atom = atoms[j]!;
      if ((atom & mask) === atom) {
        const rest = mask ^ atom;
        const candidate = 1 + dp[rest]!;
        if (candidate > best) {
          best = candidate;
          bestAtom = atom;
        }
      }
    }

    dp[mask] = best;
    choice[mask] = bestAtom;
    if (best === 1) {
      atoms.push(mask);
    }
  }

  // Step 3: Reconstruct disjoint minimal zero-sum groups and settle each in |group| - 1 transfers
  const edges: DebtEdge[] = [];
  let groupCount = 0;
  let cursor = fullMask;

  while (cursor !== 0) {
    const groupMask = choice[cursor]!;
    if (groupMask === 0 || (groupMask & cursor) !== groupMask) {
      throw new BookIsleMathError(
        'INVARIANT_VIOLATION',
        `Exact zero-sum DP reconstruction failed at mask ${cursor}`,
      );
    }

    const groupNodes: ActiveNode[] = [];
    for (let bit = 0; bit < m; bit++) {
      if ((groupMask & (1 << bit)) !== 0) {
        groupNodes.push(remaining[bit]!);
      }
    }

    edges.push(...settleZeroSumGroupGreedy(groupNodes));
    groupCount += 1;
    cursor ^= groupMask;
  }

  return { edges, groupCount };
}

/**
 * Runtime verification that applying `edges` zeros EVERY member's balance and
 * total cash flow equals the exact sum of all positive balances.
 */
function verifySimplifiedEdges(
  active: readonly ActiveNode[],
  edges: readonly DebtEdge[],
  expectedTotalPositive: bigint,
): void {
  const remaining = new Map<string, bigint>();
  for (const node of active) {
    remaining.set(node.memberId, node.bal);
  }

  let totalFlow = 0n;
  for (let i = 0; i < edges.length; i++) {
    const edge = edges[i]!;
    assertPositiveCents(edge.amountCents, `edges[${i}].amountCents`);
    if (edge.fromMemberId === edge.toMemberId) {
      throw new BookIsleMathError(
        'INVARIANT_VIOLATION',
        `Simplified debt edge cannot be self-transfer: ${edge.fromMemberId}`,
      );
    }
    const amt = BigInt(edge.amountCents);
    totalFlow += amt;
    remaining.set(edge.fromMemberId, (remaining.get(edge.fromMemberId) ?? 0n) + amt);
    remaining.set(edge.toMemberId, (remaining.get(edge.toMemberId) ?? 0n) - amt);
  }

  for (const [memberId, bal] of remaining.entries()) {
    if (bal !== 0n) {
      throw new BookIsleMathError(
        'INVARIANT_VIOLATION',
        `Simplified debts failed to zero balance for member ${memberId}: remaining=${bal}`,
      );
    }
  }

  if (totalFlow !== expectedTotalPositive) {
    throw new BookIsleMathError(
      'INVARIANT_VIOLATION',
      `Simplified debt total cash flow (${totalFlow}) !== sum of positive balances (${expectedTotalPositive})`,
    );
  }

  if (active.length >= 2 && edges.length > active.length - 1) {
    throw new BookIsleMathError(
      'INVARIANT_VIOLATION',
      `Simplified debt edge count (${edges.length}) exceeds upper bound (${active.length - 1})`,
    );
  }
}

/**
 * Minimizes the number of debt settlement transfers and returns full diagnostic metadata.
 *
 * - Cancels exact opposite pairs first (provably optimal).
 * - Uses exact zero-sum subset partitioning DP when remaining active non-zero members <= 14.
 * - Falls back to largest-creditor / largest-debtor greedy matching for larger groups.
 * - Runtime-asserts that applying all transfers zeros EVERY member's balance and total flow
 *   equals the sum of positive balances.
 */
export function simplifyDebtsDetailed(
  balances: readonly MemberBalanceInput[],
): SimplifyDebtsResult {
  const seen = new Set<string>();
  const active: ActiveNode[] = [];
  let sumAll = 0n;
  let totalPositive = 0n;

  for (let i = 0; i < balances.length; i++) {
    const item = balances[i]!;
    if (typeof item.memberId !== 'string' || item.memberId.trim().length === 0) {
      throw new BookIsleMathError(
        'INVALID_MEMBER_ID',
        `balances[${i}].memberId must be a non-empty string`,
      );
    }
    if (seen.has(item.memberId)) {
      throw new BookIsleMathError(
        'DUPLICATE_MEMBER',
        `Duplicate memberId in balances: ${item.memberId}`,
      );
    }
    seen.add(item.memberId);

    assertSafeCents(item.netBalanceCents, `balances[${i}].netBalanceCents`);
    const bal = BigInt(item.netBalanceCents);
    sumAll += bal;
    if (bal !== 0n) {
      active.push({ memberId: item.memberId, bal });
      if (bal > 0n) {
        totalPositive += bal;
      }
    }
  }

  if (sumAll !== 0n) {
    throw new BookIsleMathError(
      'NON_ZERO_SUM_BALANCES',
      `Member balances must sum to 0, received sum=${sumAll}`,
    );
  }

  if (active.length === 0) {
    return {
      edges: [],
      algorithm: 'empty',
      activeMemberCount: 0,
      totalFlowCents: 0,
      zeroSumGroupCount: 0,
    };
  }

  active.sort((a, b) => compareIds(a.memberId, b.memberId));

  const { pairEdges, remaining, pairGroupCount } = cancelExactOppositePairs(active);
  const edges: DebtEdge[] = [...pairEdges];
  let algorithm: DebtSimplificationAlgorithm;
  let zeroSumGroupCount = pairGroupCount;

  if (remaining.length <= EXACT_SIMPLIFY_MAX_MEMBERS) {
    algorithm = 'exact_subset_dp';
    const solved = solveExactZeroSumPartition(remaining);
    edges.push(...solved.edges);
    zeroSumGroupCount += solved.groupCount;
  } else {
    algorithm = 'greedy';
    edges.push(...settleZeroSumGroupGreedy(remaining));
    zeroSumGroupCount += 1;
  }

  sortDebtEdges(edges);
  verifySimplifiedEdges(active, edges, totalPositive);

  return {
    edges,
    algorithm,
    activeMemberCount: active.length,
    totalFlowCents: bigIntToSafeCents(totalPositive, 'totalFlowCents'),
    zeroSumGroupCount,
  };
}

/**
 * Minimizes the number of settlement transfers needed to zero all member balances.
 *
 * Uses exact zero-sum subset partitioning DP for up to 14 active non-zero members
 * and deterministic greedy fallback for larger groups.
 */
export function simplifyDebts(balances: readonly MemberBalanceInput[]): DebtEdge[] {
  return simplifyDebtsDetailed(balances).edges;
}
