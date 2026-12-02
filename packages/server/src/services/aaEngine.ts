import type { DatabaseSync } from 'node:sqlite';
import {
  computeLedgerBalances,
  computeMemberTrace,
  computePairwiseDebts,
  simplifyDebts,
  type AASummaryResponse,
  type MemberTraceResult,
  type Settlement,
} from '@bookisle/core';
import { notFound } from '../errors.js';
import { getLedgerMemberById, listLedgerMembers, type LedgerMemberDto } from './ledgerService.js';
import { hydrateTransactionRows, type TransactionDto } from './transactionService.js';

interface SettlementRow {
  id: string;
  ledger_id: string;
  from_member_id: string;
  to_member_id: string;
  amount_cents: number;
  settled_at: string;
  note: string;
  created_by_user_id: string;
  created_at: string;
}

export function listLedgerSettlements(db: DatabaseSync, ledgerId: string): Settlement[] {
  const rows = db
    .prepare(
      `SELECT id, ledger_id, from_member_id, to_member_id, amount_cents, settled_at, note, created_by_user_id, created_at
       FROM settlements
       WHERE ledger_id = ?
       ORDER BY settled_at DESC, created_at DESC`
    )
    .all(ledgerId) as unknown as SettlementRow[];

  return rows.map((r) => ({
    id: r.id,
    ledgerId: r.ledger_id,
    fromMemberId: r.from_member_id,
    toMemberId: r.to_member_id,
    amountCents: Number(r.amount_cents),
    settledAt: r.settled_at,
    note: r.note,
    createdBy: r.created_by_user_id,
    createdAt: r.created_at,
  }));
}

export function listLedgerSplitTransactions(db: DatabaseSync, ledgerId: string): TransactionDto[] {
  const rows = db
    .prepare(
      `SELECT t.*, c.name AS category_name
       FROM transactions t
       LEFT JOIN categories c ON c.id = t.category_id
       WHERE t.ledger_id = ? AND t.is_split = 1
       ORDER BY t.occurred_at ASC, t.created_at ASC`
    )
    .all(ledgerId) as any[];

  return hydrateTransactionRows(db, ledgerId, rows);
}

export function computeLedgerAASummary(db: DatabaseSync, ledgerId: string): AASummaryResponse {
  const members = listLedgerMembers(db, ledgerId);
  const splitTransactions = listLedgerSplitTransactions(db, ledgerId);
  const settlements = listLedgerSettlements(db, ledgerId);

  const balanceSummary = computeLedgerBalances(
    splitTransactions,
    settlements,
    members.map((m) => ({ id: m.id, displayName: m.displayName }))
  );

  const simplifiedDebts = simplifyDebts(balanceSummary.members);
  const pairwiseDebts = computePairwiseDebts(splitTransactions, settlements);

  return {
    balanced: balanceSummary.balanced,
    totalBalanceCheck: balanceSummary.zeroSumCheckCents,
    members: balanceSummary.members,
    simplifiedDebts,
    pairwiseDebts,
    stats: {
      splitTransactionCount: splitTransactions.length,
      settlementCount: settlements.length,
      totalReceivableCents: balanceSummary.totalReceivableCents,
      totalPayableCents: balanceSummary.totalPayableCents,
      simplifiedTransferCount: simplifiedDebts.length,
      pairwiseTransferCount: pairwiseDebts.length,
    },
  };
}

export interface MemberTraceResponse extends MemberTraceResult {
  member: LedgerMemberDto;
}

export function computeLedgerMemberTrace(
  db: DatabaseSync,
  ledgerId: string,
  memberId: string
): MemberTraceResponse {
  const member = getLedgerMemberById(db, ledgerId, memberId);
  if (!member) {
    throw notFound('成员不存在或不属于当前账本');
  }

  const splitTransactions = listLedgerSplitTransactions(db, ledgerId);
  const settlements = listLedgerSettlements(db, ledgerId);
  const trace = computeMemberTrace(memberId, splitTransactions, settlements);

  return {
    member,
    ...trace,
  };
}
