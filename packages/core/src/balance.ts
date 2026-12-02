import {
  BookIsleMathError,
  assertPositiveCents,
  bigIntToSafeCents,
  compareIds,
} from './money.js';
import { settleZeroSumGroupGreedy } from './debt.js';
import { assertValidSplitResult } from './split.js';
import type {
  DebtEdge,
  LedgerBalanceSummary,
  LedgerMember,
  MemberBalance,
  MemberTraceItem,
  MemberTraceResult,
  SettlementLike,
  SplitResult,
  SplitTransactionLike,
} from './types.js';

interface MemberAccumulator {
  memberId: string;
  displayName?: string;
  totalPaid: bigint;
  totalShare: bigint;
  totalIncomeReceived: bigint;
  totalIncomeEntitled: bigint;
  totalSettlementPaid: bigint;
  totalSettlementReceived: bigint;
  netBalance: bigint;
}

function assertValidMemberId(memberId: unknown, fieldName: string): asserts memberId is string {
  if (typeof memberId !== 'string' || memberId.trim().length === 0) {
    throw new BookIsleMathError(
      'INVALID_MEMBER_ID',
      `${fieldName} must be a non-empty string`,
    );
  }
}

function getValidatedSplitResult(tx: SplitTransactionLike): SplitResult {
  if (!tx.splitResult) {
    throw new BookIsleMathError(
      'MISSING_SPLIT_RESULT',
      `Split transaction ${tx.id} has isSplit=true but is missing splitResult`,
    );
  }
  assertValidSplitResult(tx.splitResult);
  if (tx.amountCents !== tx.splitResult.totalCents) {
    throw new BookIsleMathError(
      'INVARIANT_VIOLATION',
      `Transaction ${tx.id} amountCents (${tx.amountCents}) !== splitResult.totalCents (${tx.splitResult.totalCents})`,
    );
  }
  return tx.splitResult;
}

function validateSettlement(settlement: SettlementLike): void {
  assertValidMemberId(settlement.fromMemberId, `settlement(${settlement.id}).fromMemberId`);
  assertValidMemberId(settlement.toMemberId, `settlement(${settlement.id}).toMemberId`);
  if (settlement.fromMemberId === settlement.toMemberId) {
    throw new BookIsleMathError(
      'SELF_SETTLEMENT',
      `Settlement ${settlement.id} cannot have identical fromMemberId and toMemberId (${settlement.fromMemberId})`,
    );
  }
  assertPositiveCents(settlement.amountCents, `settlement(${settlement.id}).amountCents`);
}

function createAccumulator(memberId: string, displayName?: string): MemberAccumulator {
  return {
    memberId,
    displayName,
    totalPaid: 0n,
    totalShare: 0n,
    totalIncomeReceived: 0n,
    totalIncomeEntitled: 0n,
    totalSettlementPaid: 0n,
    totalSettlementReceived: 0n,
    netBalance: 0n,
  };
}

/**
 * Computes exact per-member net balances across all AA split transactions and settlements
 * in a ledger using pure BigInt accumulation, runtime-verifying strict zero-sum conservation.
 */
export function computeLedgerBalances(
  transactions: readonly SplitTransactionLike[],
  settlements: readonly SettlementLike[],
  members?: readonly Pick<LedgerMember, 'id' | 'displayName'>[],
): LedgerBalanceSummary {
  const accumulators = new Map<string, MemberAccumulator>();
  const orderedIds: string[] = [];

  if (members) {
    for (const m of members) {
      assertValidMemberId(m.id, 'members[].id');
      if (!accumulators.has(m.id)) {
        accumulators.set(m.id, createAccumulator(m.id, m.displayName));
        orderedIds.push(m.id);
      }
    }
  }

  const getOrCreate = (memberId: string): MemberAccumulator => {
    let acc = accumulators.get(memberId);
    if (!acc) {
      acc = createAccumulator(memberId);
      accumulators.set(memberId, acc);
    }
    return acc;
  };

  for (const tx of transactions) {
    if (!tx.isSplit) {
      continue;
    }
    const split = getValidatedSplitResult(tx);
    for (const d of split.deltas) {
      const acc = getOrCreate(d.memberId);
      const paid = BigInt(d.paidCents);
      const share = BigInt(d.shareCents);
      const delta = BigInt(d.deltaCents);

      if (split.direction === 'expense') {
        acc.totalPaid += paid;
        acc.totalShare += share;
      } else {
        acc.totalIncomeReceived += paid;
        acc.totalIncomeEntitled += share;
      }
      acc.netBalance += delta;
    }
  }

  for (const settlement of settlements) {
    validateSettlement(settlement);
    const amt = BigInt(settlement.amountCents);
    const fromAcc = getOrCreate(settlement.fromMemberId);
    const toAcc = getOrCreate(settlement.toMemberId);

    fromAcc.totalSettlementPaid += amt;
    fromAcc.netBalance += amt;

    toAcc.totalSettlementReceived += amt;
    toAcc.netBalance -= amt;
  }

  // Deterministic member ordering: explicit `members` order first, then any extra members sorted lexicographically
  const knownSet = new Set(orderedIds);
  const extraIds = Array.from(accumulators.keys())
    .filter((id) => !knownSet.has(id))
    .sort(compareIds);
  const finalIds = members ? [...orderedIds, ...extraIds] : Array.from(accumulators.keys()).sort(compareIds);

  let totalReceivable = 0n;
  let totalPayable = 0n;
  let zeroSumCheck = 0n;

  const memberBalances: MemberBalance[] = finalIds.map((id) => {
    const acc = accumulators.get(id)!;

    const recomputedNet =
      (acc.totalPaid - acc.totalShare) +
      (acc.totalIncomeEntitled - acc.totalIncomeReceived) +
      (acc.totalSettlementPaid - acc.totalSettlementReceived);
    if (recomputedNet !== acc.netBalance) {
      throw new BookIsleMathError(
        'INVARIANT_VIOLATION',
        `Balance accounting identity mismatch for member ${id}: ${recomputedNet} !== ${acc.netBalance}`,
      );
    }

    zeroSumCheck += acc.netBalance;
    if (acc.netBalance > 0n) {
      totalReceivable += acc.netBalance;
    } else if (acc.netBalance < 0n) {
      totalPayable += -acc.netBalance;
    }

    return {
      memberId: acc.memberId,
      ...(acc.displayName !== undefined ? { displayName: acc.displayName } : {}),
      totalPaidCents: bigIntToSafeCents(acc.totalPaid, `totalPaidCents(${id})`),
      totalShareCents: bigIntToSafeCents(acc.totalShare, `totalShareCents(${id})`),
      totalIncomeReceivedCents: bigIntToSafeCents(
        acc.totalIncomeReceived,
        `totalIncomeReceivedCents(${id})`,
      ),
      totalIncomeEntitledCents: bigIntToSafeCents(
        acc.totalIncomeEntitled,
        `totalIncomeEntitledCents(${id})`,
      ),
      totalSettlementPaidCents: bigIntToSafeCents(
        acc.totalSettlementPaid,
        `totalSettlementPaidCents(${id})`,
      ),
      totalSettlementReceivedCents: bigIntToSafeCents(
        acc.totalSettlementReceived,
        `totalSettlementReceivedCents(${id})`,
      ),
      netBalanceCents: bigIntToSafeCents(acc.netBalance, `netBalanceCents(${id})`),
    };
  });

  if (zeroSumCheck !== 0n || totalReceivable !== totalPayable) {
    throw new BookIsleMathError(
      'INVARIANT_VIOLATION',
      `Ledger balances failed zero-sum conservation: check=${zeroSumCheck}, receivable=${totalReceivable}, payable=${totalPayable}`,
    );
  }

  return {
    members: memberBalances,
    totalReceivableCents: bigIntToSafeCents(totalReceivable, 'totalReceivableCents'),
    totalPayableCents: bigIntToSafeCents(totalPayable, 'totalPayableCents'),
    zeroSumCheckCents: 0,
    balanced: true,
  };
}

/**
 * Computes raw two-party (pairwise) net debts BEFORE multi-party debt simplification.
 *
 * - Each split transaction's per-bill deltas are resolved into direct bilateral `debtor -> creditor`
 *   obligations (for single-payer bills, each participant directly owes the payer their exact share).
 * - Mutual debts between the same pair (A owes B & B owes A) are bilaterally netted.
 * - Settlements directly offset the bilateral balance between `fromMemberId` and `toMemberId`.
 * - Multi-party cycles (A -> B -> C -> A) and transitive chains (A -> B -> C) remain visible
 *   so users can compare raw pairwise details against `simplifyDebts`.
 */
export function computePairwiseDebts(
  transactions: readonly SplitTransactionLike[],
  settlements: readonly SettlementLike[],
): DebtEdge[] {
  // Map key = `${minId}\u0000${maxId}`; value > 0 means minId owes maxId, value < 0 means maxId owes minId
  const pairNet = new Map<string, bigint>();
  const memberPairs = new Map<string, readonly [string, string]>();

  const addObligation = (fromMemberId: string, toMemberId: string, amount: bigint): void => {
    if (amount === 0n || fromMemberId === toMemberId) {
      return;
    }
    const cmp = compareIds(fromMemberId, toMemberId);
    const minId = cmp < 0 ? fromMemberId : toMemberId;
    const maxId = cmp < 0 ? toMemberId : fromMemberId;
    const signedDelta = cmp < 0 ? amount : -amount;
    const key = `${minId}\u0000${maxId}`;

    if (!memberPairs.has(key)) {
      memberPairs.set(key, [minId, maxId]);
    }
    pairNet.set(key, (pairNet.get(key) ?? 0n) + signedDelta);
  };

  for (const tx of transactions) {
    if (!tx.isSplit) {
      continue;
    }
    const split = getValidatedSplitResult(tx);
    const activeBillNodes = split.deltas
      .filter((d) => d.deltaCents !== 0)
      .map((d) => ({ memberId: d.memberId, bal: BigInt(d.deltaCents) }));

    if (activeBillNodes.length === 0) {
      continue;
    }

    const billEdges = settleZeroSumGroupGreedy(activeBillNodes);
    for (const edge of billEdges) {
      addObligation(edge.fromMemberId, edge.toMemberId, BigInt(edge.amountCents));
    }
  }

  for (const settlement of settlements) {
    validateSettlement(settlement);
    // `fromMemberId` paid `toMemberId`, reducing what `fromMemberId` owes `toMemberId`
    addObligation(settlement.toMemberId, settlement.fromMemberId, BigInt(settlement.amountCents));
  }

  const edges: DebtEdge[] = [];
  for (const [key, net] of pairNet.entries()) {
    if (net === 0n) {
      continue;
    }
    const [minId, maxId] = memberPairs.get(key)!;
    if (net > 0n) {
      edges.push({
        fromMemberId: minId,
        toMemberId: maxId,
        amountCents: bigIntToSafeCents(net, 'pairwiseDebtAmountCents'),
      });
    } else {
      edges.push({
        fromMemberId: maxId,
        toMemberId: minId,
        amountCents: bigIntToSafeCents(-net, 'pairwiseDebtAmountCents'),
      });
    }
  }

  edges.sort((a, b) => {
    if (a.amountCents !== b.amountCents) {
      return b.amountCents - a.amountCents;
    }
    const fromCmp = compareIds(a.fromMemberId, b.fromMemberId);
    if (fromCmp !== 0) {
      return fromCmp;
    }
    return compareIds(a.toMemberId, b.toMemberId);
  });

  // Runtime invariant: net pairwise position for every member equals computeLedgerBalances
  const ledgerSummary = computeLedgerBalances(transactions, settlements);
  const pairwiseNetPerMember = new Map<string, bigint>();
  for (const e of edges) {
    const amt = BigInt(e.amountCents);
    pairwiseNetPerMember.set(e.fromMemberId, (pairwiseNetPerMember.get(e.fromMemberId) ?? 0n) - amt);
    pairwiseNetPerMember.set(e.toMemberId, (pairwiseNetPerMember.get(e.toMemberId) ?? 0n) + amt);
  }
  for (const m of ledgerSummary.members) {
    const pairwiseBal = pairwiseNetPerMember.get(m.memberId) ?? 0n;
    if (pairwiseBal !== BigInt(m.netBalanceCents)) {
      throw new BookIsleMathError(
        'INVARIANT_VIOLATION',
        `Pairwise net balance (${pairwiseBal}) !== ledger net balance (${m.netBalanceCents}) for member ${m.memberId}`,
      );
    }
  }

  return edges;
}

interface RawTraceEvent {
  sortOrder: number; // 0 for split transaction, 1 for settlement
  item: Omit<MemberTraceItem, 'runningBalanceCents'>;
}

/**
 * Produces a chronological, bill-by-bill and settlement-by-settlement audit trace (`账目溯源`)
 * for a specific member, whose final `runningBalanceCents` strictly equals their exact net balance.
 */
export function computeMemberTrace(
  memberId: string,
  transactions: readonly SplitTransactionLike[],
  settlements: readonly SettlementLike[],
): MemberTraceResult {
  assertValidMemberId(memberId, 'memberId');

  const events: RawTraceEvent[] = [];

  for (const tx of transactions) {
    if (!tx.isSplit) {
      continue;
    }
    const split = getValidatedSplitResult(tx);
    const delta = split.deltas.find((d) => d.memberId === memberId);
    if (!delta) {
      continue;
    }
    const participant = split.participants.find((p) => p.memberId === memberId);
    const title =
      (tx.note && tx.note.trim().length > 0 ? tx.note.trim() : null) ??
      (tx.categoryName && tx.categoryName.trim().length > 0 ? tx.categoryName.trim() : null) ??
      (split.direction === 'expense' ? 'AA 支出分账' : 'AA 收入/退款分账');

    events.push({
      sortOrder: 0,
      item: {
        id: tx.id,
        kind: split.direction === 'expense' ? 'split_expense' : 'split_income',
        occurredAt: tx.occurredAt,
        title,
        transactionType: tx.type,
        splitMode: split.mode,
        totalAmountCents: split.totalCents,
        paidOrReceivedCents: delta.paidCents,
        shareCents: delta.shareCents,
        remainderCents: participant?.remainderCents ?? 0,
        deltaCents: delta.deltaCents,
        note: tx.note ?? null,
      },
    });
  }

  for (const settlement of settlements) {
    validateSettlement(settlement);
    if (settlement.fromMemberId !== memberId && settlement.toMemberId !== memberId) {
      continue;
    }

    const isPaid = settlement.fromMemberId === memberId;
    const counterpartyMemberId = isPaid ? settlement.toMemberId : settlement.fromMemberId;
    const deltaCents = isPaid ? settlement.amountCents : -settlement.amountCents;
    const title =
      (settlement.note && settlement.note.trim().length > 0 ? settlement.note.trim() : null) ??
      (isPaid ? '结算转出' : '收到结算');

    events.push({
      sortOrder: 1,
      item: {
        id: settlement.id,
        kind: isPaid ? 'settlement_paid' : 'settlement_received',
        occurredAt: settlement.settledAt,
        title,
        totalAmountCents: settlement.amountCents,
        paidOrReceivedCents: settlement.amountCents,
        shareCents: 0,
        remainderCents: 0,
        deltaCents,
        counterpartyMemberId,
        note: settlement.note ?? null,
      },
    });
  }

  events.sort((a, b) => {
    const timeCmp = compareIds(a.item.occurredAt, b.item.occurredAt);
    if (timeCmp !== 0) {
      return timeCmp;
    }
    if (a.sortOrder !== b.sortOrder) {
      return a.sortOrder - b.sortOrder;
    }
    return compareIds(a.item.id, b.item.id);
  });

  let running = 0n;
  const items: MemberTraceItem[] = events.map((ev) => {
    running += BigInt(ev.item.deltaCents);
    return {
      ...ev.item,
      runningBalanceCents: bigIntToSafeCents(running, `runningBalanceCents(${memberId})`),
    };
  });

  const finalBalanceCents = bigIntToSafeCents(running, `finalBalanceCents(${memberId})`);

  return {
    memberId,
    items,
    finalBalanceCents,
  };
}
