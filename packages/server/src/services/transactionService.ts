import type { DatabaseSync } from 'node:sqlite';
import {
  BookIsleMathError,
  assertPositiveCents,
  calculateProportionalRefundSplit,
  calculateSplit,
  formatCents,
  type ReimbursementStatus,
  type SplitDirection,
  type SplitMode,
  type SplitParticipantInput,
  type SplitPayer,
  type SplitResult,
  type Transaction,
  type TransactionType,
} from '@bookisle/core';
import { withTransaction } from '../db/database.js';
import { badRequest, notFound } from '../errors.js';
import { newId } from '../utils/crypto.js';
import { normalizeOccurredAt, nowIso } from '../utils/dates.js';
import { recordAuditLog } from './audit.js';

export interface SplitParticipantPayload {
  memberId: string;
  basisPoints?: number;
  percentBps?: number;
  shares?: number;
  exactCents?: number;
}

export interface CreateTransactionInput {
  type: TransactionType;
  amountCents: number;
  currency?: string;
  occurredAt?: string;
  note?: string;
  categoryId?: string | null;
  accountId?: string | null;
  fromAccountId?: string | null;
  toAccountId?: string | null;
  relatedTransactionId?: string | null;
  reimbursementStatus?: ReimbursementStatus;
  tagIds?: string[];
  attachmentIds?: string[];
  isSplit?: boolean;
  splitMode?: SplitMode | null;
  splitDirection?: SplitDirection | null;
  payers?: SplitPayer[];
  participants?: SplitParticipantPayload[];
  proportionalRefund?: boolean;
  recurringRuleId?: string | null;
  recurringOccurrenceDate?: string | null;
}

export interface UpdateTransactionInput {
  type?: TransactionType;
  amountCents?: number;
  occurredAt?: string;
  note?: string;
  categoryId?: string | null;
  accountId?: string | null;
  fromAccountId?: string | null;
  toAccountId?: string | null;
  relatedTransactionId?: string | null;
  reimbursementStatus?: ReimbursementStatus;
  tagIds?: string[];
  attachmentIds?: string[];
  isSplit?: boolean;
  splitMode?: SplitMode | null;
  splitDirection?: SplitDirection | null;
  payers?: SplitPayer[];
  participants?: SplitParticipantPayload[];
  proportionalRefund?: boolean;
}

export interface ActorInfo {
  userId: string;
  memberId: string | null;
  displayName: string;
}

export interface TransactionDto extends Transaction {
  fromAccountId?: string | null;
  recurringRuleId?: string | null;
}

interface TransactionRow {
  id: string;
  ledger_id: string;
  type: TransactionType;
  amount_cents: number;
  currency: string;
  note: string;
  occurred_at: string;
  category_id: string | null;
  category_name: string | null;
  account_id: string | null;
  from_account_id: string | null;
  to_account_id: string | null;
  related_transaction_id: string | null;
  reimbursement_status: ReimbursementStatus;
  is_split: number;
  split_mode: SplitMode | null;
  split_direction: SplitDirection | null;
  split_result_json: string | null;
  created_by_user_id: string;
  recurring_rule_id: string | null;
  created_at: string;
  updated_at: string;
}

function assertCategoryInLedger(db: DatabaseSync, ledgerId: string, categoryId: string): void {
  const row = db
    .prepare('SELECT id FROM categories WHERE id = ? AND ledger_id = ?')
    .get(categoryId, ledgerId) as { id: string } | undefined;
  if (!row) {
    throw badRequest('指定的分类不存在或不属于当前账本', 'INVALID_CATEGORY');
  }
}

function assertAccountInLedger(db: DatabaseSync, ledgerId: string, accountId: string, field: string): void {
  const row = db
    .prepare('SELECT id FROM accounts WHERE id = ? AND ledger_id = ?')
    .get(accountId, ledgerId) as { id: string } | undefined;
  if (!row) {
    throw badRequest(`指定的账户(${field})不存在或不属于当前账本`, 'INVALID_ACCOUNT');
  }
}

function assertTagsInLedger(db: DatabaseSync, ledgerId: string, tagIds: string[]): string[] {
  const unique = Array.from(new Set(tagIds.filter(Boolean)));
  for (const tagId of unique) {
    const row = db
      .prepare('SELECT id FROM tags WHERE id = ? AND ledger_id = ?')
      .get(tagId, ledgerId) as { id: string } | undefined;
    if (!row) {
      throw badRequest(`标签 ${tagId} 不存在或不属于当前账本`, 'INVALID_TAG');
    }
  }
  return unique;
}

function assertAttachmentsInLedger(db: DatabaseSync, ledgerId: string, attachmentIds: string[]): string[] {
  const unique = Array.from(new Set(attachmentIds.filter(Boolean)));
  for (const attId of unique) {
    const row = db
      .prepare('SELECT id FROM attachments WHERE id = ? AND ledger_id = ?')
      .get(attId, ledgerId) as { id: string } | undefined;
    if (!row) {
      throw badRequest(`附件 ${attId} 不存在或不属于当前账本`, 'INVALID_ATTACHMENT');
    }
  }
  return unique;
}

function assertMembersInLedger(db: DatabaseSync, ledgerId: string, memberIds: string[]): void {
  const unique = Array.from(new Set(memberIds));
  for (const memberId of unique) {
    const row = db
      .prepare("SELECT id FROM ledger_members WHERE id = ? AND ledger_id = ? AND status = 'active'")
      .get(memberId, ledgerId) as { id: string } | undefined;
    if (!row) {
      throw badRequest(`成员 ${memberId} 不存在或不属于当前账本`, 'INVALID_MEMBER');
    }
  }
}

function computeSplitForTransaction(
  db: DatabaseSync,
  ledgerId: string,
  txType: TransactionType,
  amountCents: number,
  relatedTransactionId: string | null,
  input: {
    splitMode?: SplitMode | null;
    splitDirection?: SplitDirection | null;
    payers?: SplitPayer[];
    participants?: SplitParticipantPayload[];
    proportionalRefund?: boolean;
  }
): SplitResult {
  if (txType === 'transfer') {
    throw badRequest('转账类型交易不支持 AA 分账', 'TRANSFER_CANNOT_SPLIT');
  }

  const allMemberIds: string[] = [];
  if (input.payers) {
    for (const p of input.payers) allMemberIds.push(p.memberId);
  }
  if (input.participants) {
    for (const p of input.participants) allMemberIds.push(p.memberId);
  }
  assertMembersInLedger(db, ledgerId, allMemberIds);

  // Support automatic proportional refund split linked to an original split transaction
  if (
    txType === 'refund' &&
    relatedTransactionId &&
    (input.proportionalRefund || !input.participants || input.participants.length === 0)
  ) {
    const origRow = db
      .prepare('SELECT is_split, split_result_json FROM transactions WHERE id = ? AND ledger_id = ?')
      .get(relatedTransactionId, ledgerId) as { is_split: number; split_result_json: string | null } | undefined;

    if (!origRow || !origRow.is_split || !origRow.split_result_json) {
      throw badRequest('关联原账单未启用 AA 分账，无法按原账单比例生成退款分账', 'RELATED_TX_NOT_SPLIT');
    }
    const originalSplit = JSON.parse(origRow.split_result_json) as SplitResult;
    try {
      return calculateProportionalRefundSplit({
        originalSplit,
        refundCents: amountCents,
        receivers: input.payers && input.payers.length > 0 ? input.payers : undefined,
      });
    } catch (err) {
      if (err instanceof BookIsleMathError) {
        throw badRequest(err.message, err.code);
      }
      throw err;
    }
  }

  if (!input.splitMode) {
    throw badRequest('启用 AA 分账时必须指定分账模式 (splitMode)', 'MISSING_SPLIT_MODE');
  }
  if (!input.payers || input.payers.length === 0) {
    throw badRequest('启用 AA 分账时至少需要一位付款人或收款人', 'EMPTY_PAYERS');
  }
  if (!input.participants || input.participants.length === 0) {
    throw badRequest('启用 AA 分账时至少需要一位参与分账成员', 'EMPTY_PARTICIPANTS');
  }

  const direction: SplitDirection =
    input.splitDirection ?? (txType === 'income' || txType === 'refund' ? 'income' : 'expense');

  const normalizedParticipants: SplitParticipantInput[] = input.participants.map((p) => ({
    memberId: p.memberId,
    basisPoints: p.basisPoints ?? p.percentBps,
    shares: p.shares,
    exactCents: p.exactCents,
  }));

  try {
    return calculateSplit({
      direction,
      totalCents: amountCents,
      mode: input.splitMode,
      payers: input.payers,
      participants: normalizedParticipants,
    });
  } catch (err) {
    if (err instanceof BookIsleMathError) {
      throw badRequest(err.message, err.code);
    }
    throw err;
  }
}

function writeSplitRows(
  db: DatabaseSync,
  ledgerId: string,
  transactionId: string,
  splitResult: SplitResult | null
): void {
  db.prepare('DELETE FROM transaction_split_payers WHERE transaction_id = ?').run(transactionId);
  db.prepare('DELETE FROM transaction_split_participants WHERE transaction_id = ?').run(transactionId);

  if (!splitResult) return;

  const insertPayer = db.prepare(
    `INSERT INTO transaction_split_payers (id, ledger_id, transaction_id, member_id, amount_cents)
     VALUES (?, ?, ?, ?, ?)`
  );
  for (const payer of splitResult.payers) {
    insertPayer.run(newId(), ledgerId, transactionId, payer.memberId, payer.amountCents);
  }

  const insertParticipant = db.prepare(
    `INSERT INTO transaction_split_participants (
      id, ledger_id, transaction_id, member_id, amount_cents, base_cents, remainder_cents, basis_points, shares
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const part of splitResult.participants) {
    insertParticipant.run(
      newId(),
      ledgerId,
      transactionId,
      part.memberId,
      part.amountCents,
      part.baseCents,
      part.remainderCents,
      part.basisPoints ?? null,
      part.shares ?? null
    );
  }
}

export function hydrateTransactionRows(
  db: DatabaseSync,
  ledgerId: string,
  rows: TransactionRow[]
): TransactionDto[] {
  if (rows.length === 0) return [];

  const txIds = rows.map((r) => r.id);
  const placeholders = txIds.map(() => '?').join(', ');

  const tagRows = db
    .prepare(`SELECT transaction_id, tag_id FROM transaction_tags WHERE transaction_id IN (${placeholders})`)
    .all(...txIds) as Array<{ transaction_id: string; tag_id: string }>;

  const tagsByTx = new Map<string, string[]>();
  for (const r of tagRows) {
    const arr = tagsByTx.get(r.transaction_id) ?? [];
    arr.push(r.tag_id);
    tagsByTx.set(r.transaction_id, arr);
  }

  const attRows = db
    .prepare(
      `SELECT id, transaction_id FROM attachments
       WHERE ledger_id = ? AND transaction_id IN (${placeholders})
       ORDER BY created_at ASC`
    )
    .all(ledgerId, ...txIds) as Array<{ id: string; transaction_id: string }>;

  const attsByTx = new Map<string, string[]>();
  for (const r of attRows) {
    const arr = attsByTx.get(r.transaction_id) ?? [];
    arr.push(r.id);
    attsByTx.set(r.transaction_id, arr);
  }

  return rows.map((row) => {
    let splitResult: SplitResult | null = null;
    if (row.is_split && row.split_result_json) {
      try {
        splitResult = JSON.parse(row.split_result_json) as SplitResult;
      } catch {
        splitResult = null;
      }
    }
    return {
      id: row.id,
      ledgerId: row.ledger_id,
      type: row.type,
      amountCents: Number(row.amount_cents),
      currency: row.currency,
      occurredAt: row.occurred_at,
      note: row.note,
      categoryId: row.category_id,
      categoryName: row.category_name ?? null,
      accountId: row.account_id,
      fromAccountId: row.from_account_id ?? row.account_id,
      toAccountId: row.to_account_id,
      relatedTransactionId: row.related_transaction_id,
      reimbursementStatus: row.reimbursement_status,
      isSplit: Boolean(row.is_split),
      splitMode: row.split_mode,
      splitResult,
      tagIds: tagsByTx.get(row.id) ?? [],
      attachmentIds: attsByTx.get(row.id) ?? [],
      recurringRuleId: row.recurring_rule_id,
      createdBy: row.created_by_user_id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  });
}

export function getTransactionById(
  db: DatabaseSync,
  ledgerId: string,
  txId: string
): TransactionDto | null {
  const row = db
    .prepare(
      `SELECT t.*, c.name AS category_name
       FROM transactions t
       LEFT JOIN categories c ON c.id = t.category_id
       WHERE t.id = ? AND t.ledger_id = ?`
    )
    .get(txId, ledgerId) as unknown as TransactionRow | undefined;

  if (!row) return null;
  return hydrateTransactionRows(db, ledgerId, [row])[0] ?? null;
}

export function createTransaction(
  db: DatabaseSync,
  ledgerId: string,
  currency: string,
  actor: ActorInfo,
  input: CreateTransactionInput,
  options: { skipAudit?: boolean } = {}
): TransactionDto {
  try {
    assertPositiveCents(input.amountCents, 'amountCents');
  } catch (err) {
    if (err instanceof BookIsleMathError) {
      throw badRequest(err.message, err.code);
    }
    throw err;
  }

  const occurredAt = normalizeOccurredAt(input.occurredAt);
  const note = (input.note ?? '').trim();
  const categoryId = input.categoryId ?? null;
  let accountId = input.accountId ?? null;
  let fromAccountId = input.fromAccountId ?? null;
  const toAccountId = input.toAccountId ?? null;
  const relatedTransactionId = input.relatedTransactionId ?? null;

  if (input.type === 'transfer') {
    fromAccountId = fromAccountId ?? accountId;
    accountId = fromAccountId;
    if (!fromAccountId || !toAccountId) {
      throw badRequest('转账交易必须指定转出账户 (fromAccountId) 和转入账户 (toAccountId)', 'TRANSFER_ACCOUNTS_REQUIRED');
    }
    if (fromAccountId === toAccountId) {
      throw badRequest('转出账户和转入账户不能相同', 'TRANSFER_SAME_ACCOUNT');
    }
  }

  const reimbursementStatus: ReimbursementStatus =
    input.reimbursementStatus ?? (input.type === 'reimbursement' ? 'pending' : 'none');

  return withTransaction(db, () => {
    if (categoryId) {
      assertCategoryInLedger(db, ledgerId, categoryId);
    }
    if (accountId) {
      assertAccountInLedger(db, ledgerId, accountId, 'accountId');
    }
    if (fromAccountId && fromAccountId !== accountId) {
      assertAccountInLedger(db, ledgerId, fromAccountId, 'fromAccountId');
    }
    if (toAccountId) {
      assertAccountInLedger(db, ledgerId, toAccountId, 'toAccountId');
    }
    if (relatedTransactionId) {
      const rel = db
        .prepare('SELECT id FROM transactions WHERE id = ? AND ledger_id = ?')
        .get(relatedTransactionId, ledgerId) as { id: string } | undefined;
      if (!rel) {
        throw badRequest('关联原账单不存在或不属于当前账本', 'INVALID_RELATED_TRANSACTION');
      }
    }

    const tagIds = assertTagsInLedger(db, ledgerId, input.tagIds ?? []);
    const attachmentIds = assertAttachmentsInLedger(db, ledgerId, input.attachmentIds ?? []);

    const isSplit = Boolean(input.isSplit);
    let splitResult: SplitResult | null = null;
    if (isSplit) {
      splitResult = computeSplitForTransaction(
        db,
        ledgerId,
        input.type,
        input.amountCents,
        relatedTransactionId,
        {
          splitMode: input.splitMode,
          splitDirection: input.splitDirection,
          payers: input.payers,
          participants: input.participants,
          proportionalRefund: input.proportionalRefund,
        }
      );
    }

    const txId = newId();
    const ts = nowIso();

    db.prepare(
      `INSERT INTO transactions (
        id, ledger_id, type, amount_cents, currency, note, occurred_at,
        category_id, account_id, from_account_id, to_account_id, related_transaction_id,
        reimbursement_status, is_split, split_mode, split_direction, split_result_json,
        created_by_user_id, recurring_rule_id, recurring_occurrence_date, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      txId,
      ledgerId,
      input.type,
      input.amountCents,
      input.currency ?? currency,
      note,
      occurredAt,
      categoryId,
      accountId,
      fromAccountId,
      toAccountId,
      relatedTransactionId,
      reimbursementStatus,
      isSplit ? 1 : 0,
      splitResult?.mode ?? null,
      splitResult?.direction ?? null,
      splitResult ? JSON.stringify(splitResult) : null,
      actor.userId,
      input.recurringRuleId ?? null,
      input.recurringOccurrenceDate ?? null,
      ts,
      ts
    );

    if (tagIds.length > 0) {
      const insertTag = db.prepare(
        'INSERT OR IGNORE INTO transaction_tags (transaction_id, tag_id) VALUES (?, ?)'
      );
      for (const tagId of tagIds) {
        insertTag.run(txId, tagId);
      }
    }

    if (attachmentIds.length > 0) {
      const updateAtt = db.prepare(
        'UPDATE attachments SET transaction_id = ? WHERE id = ? AND ledger_id = ?'
      );
      for (const attId of attachmentIds) {
        updateAtt.run(txId, attId, ledgerId);
      }
    }

    writeSplitRows(db, ledgerId, txId, splitResult);

    if (!options.skipAudit) {
      const typeLabel = transactionTypeLabel(input.type);
      const splitLabel = isSplit ? ' (AA分账)' : '';
      recordAuditLog(db, {
        ledgerId,
        actorUserId: actor.userId,
        actorMemberId: actor.memberId,
        actorName: actor.displayName,
        action: 'transaction.create',
        entityType: 'transaction',
        entityId: txId,
        summary: `新增${typeLabel}${splitLabel} ${formatCents(input.amountCents)}${note ? ` ${note}` : ''}`,
        detail: {
          type: input.type,
          amountCents: input.amountCents,
          isSplit,
          splitMode: splitResult?.mode ?? null,
        },
      });
    }

    const created = getTransactionById(db, ledgerId, txId);
    if (!created) {
      throw notFound('账单创建失败');
    }
    return created;
  });
}

export function updateTransaction(
  db: DatabaseSync,
  ledgerId: string,
  txId: string,
  actor: ActorInfo,
  input: UpdateTransactionInput
): TransactionDto {
  return withTransaction(db, () => {
    const existing = getTransactionById(db, ledgerId, txId);
    if (!existing) {
      throw notFound('账单不存在');
    }

    const nextType = input.type ?? existing.type;
    const nextAmountCents = input.amountCents ?? existing.amountCents;
    try {
      assertPositiveCents(nextAmountCents, 'amountCents');
    } catch (err) {
      if (err instanceof BookIsleMathError) {
        throw badRequest(err.message, err.code);
      }
      throw err;
    }

    const nextOccurredAt = input.occurredAt !== undefined ? normalizeOccurredAt(input.occurredAt) : existing.occurredAt;
    const nextNote = input.note !== undefined ? input.note.trim() : (existing.note ?? '');
    const nextCategoryId = input.categoryId !== undefined ? input.categoryId : existing.categoryId;
    let nextAccountId = input.accountId !== undefined ? input.accountId : existing.accountId;
    let nextFromAccountId =
      input.fromAccountId !== undefined ? input.fromAccountId : (existing.fromAccountId ?? existing.accountId);
    const nextToAccountId = input.toAccountId !== undefined ? input.toAccountId : (existing.toAccountId ?? null);
    const nextRelatedTxId =
      input.relatedTransactionId !== undefined
        ? input.relatedTransactionId
        : (existing.relatedTransactionId ?? null);
    const nextReimbursementStatus = input.reimbursementStatus ?? existing.reimbursementStatus;

    if (nextType === 'transfer') {
      nextFromAccountId = nextFromAccountId ?? nextAccountId;
      nextAccountId = nextFromAccountId;
      if (!nextFromAccountId || !nextToAccountId) {
        throw badRequest('转账交易必须指定转出账户和转入账户', 'TRANSFER_ACCOUNTS_REQUIRED');
      }
      if (nextFromAccountId === nextToAccountId) {
        throw badRequest('转出账户和转入账户不能相同', 'TRANSFER_SAME_ACCOUNT');
      }
    }

    if (nextCategoryId) assertCategoryInLedger(db, ledgerId, nextCategoryId);
    if (nextAccountId) assertAccountInLedger(db, ledgerId, nextAccountId, 'accountId');
    if (nextFromAccountId && nextFromAccountId !== nextAccountId) {
      assertAccountInLedger(db, ledgerId, nextFromAccountId, 'fromAccountId');
    }
    if (nextToAccountId) assertAccountInLedger(db, ledgerId, nextToAccountId, 'toAccountId');
    if (nextRelatedTxId) {
      if (nextRelatedTxId === txId) {
        throw badRequest('账单不能关联自身');
      }
      const rel = db
        .prepare('SELECT id FROM transactions WHERE id = ? AND ledger_id = ?')
        .get(nextRelatedTxId, ledgerId) as { id: string } | undefined;
      if (!rel) {
        throw badRequest('关联原账单不存在或不属于当前账本');
      }
    }

    const nextIsSplit = input.isSplit !== undefined ? input.isSplit : existing.isSplit;
    let nextSplitResult: SplitResult | null = existing.splitResult ?? null;

    const splitTouched =
      input.isSplit !== undefined ||
      input.splitMode !== undefined ||
      input.splitDirection !== undefined ||
      input.payers !== undefined ||
      input.participants !== undefined ||
      input.proportionalRefund !== undefined ||
      input.amountCents !== undefined ||
      input.type !== undefined;

    if (!nextIsSplit) {
      nextSplitResult = null;
    } else if (splitTouched) {
      const mode = input.splitMode ?? existing.splitMode ?? existing.splitResult?.mode;
      const payers = input.payers ?? existing.splitResult?.payers;
      const participants: SplitParticipantPayload[] | undefined =
        input.participants ??
        existing.splitResult?.participants.map((p) => ({
          memberId: p.memberId,
          basisPoints: p.basisPoints,
          shares: p.shares,
          exactCents: mode === 'exact' ? p.amountCents : undefined,
        }));

      nextSplitResult = computeSplitForTransaction(
        db,
        ledgerId,
        nextType,
        nextAmountCents,
        nextRelatedTxId,
        {
          splitMode: mode,
          splitDirection: input.splitDirection ?? existing.splitResult?.direction ?? null,
          payers,
          participants,
          proportionalRefund: input.proportionalRefund,
        }
      );
    }

    const ts = nowIso();
    db.prepare(
      `UPDATE transactions SET
        type = ?, amount_cents = ?, note = ?, occurred_at = ?,
        category_id = ?, account_id = ?, from_account_id = ?, to_account_id = ?,
        related_transaction_id = ?, reimbursement_status = ?,
        is_split = ?, split_mode = ?, split_direction = ?, split_result_json = ?,
        updated_at = ?
       WHERE id = ? AND ledger_id = ?`
    ).run(
      nextType,
      nextAmountCents,
      nextNote,
      nextOccurredAt,
      nextCategoryId,
      nextAccountId,
      nextFromAccountId,
      nextToAccountId,
      nextRelatedTxId,
      nextReimbursementStatus,
      nextIsSplit ? 1 : 0,
      nextSplitResult?.mode ?? null,
      nextSplitResult?.direction ?? null,
      nextSplitResult ? JSON.stringify(nextSplitResult) : null,
      ts,
      txId,
      ledgerId
    );

    if (input.tagIds !== undefined) {
      const validTags = assertTagsInLedger(db, ledgerId, input.tagIds);
      db.prepare('DELETE FROM transaction_tags WHERE transaction_id = ?').run(txId);
      const ins = db.prepare('INSERT OR IGNORE INTO transaction_tags (transaction_id, tag_id) VALUES (?, ?)');
      for (const tagId of validTags) {
        ins.run(txId, tagId);
      }
    }

    if (input.attachmentIds !== undefined) {
      const validAtts = assertAttachmentsInLedger(db, ledgerId, input.attachmentIds);
      db.prepare('UPDATE attachments SET transaction_id = NULL WHERE ledger_id = ? AND transaction_id = ?').run(
        ledgerId,
        txId
      );
      const upd = db.prepare('UPDATE attachments SET transaction_id = ? WHERE id = ? AND ledger_id = ?');
      for (const attId of validAtts) {
        upd.run(txId, attId, ledgerId);
      }
    }

    if (splitTouched || !nextIsSplit) {
      writeSplitRows(db, ledgerId, txId, nextSplitResult);
    }

    recordAuditLog(db, {
      ledgerId,
      actorUserId: actor.userId,
      actorMemberId: actor.memberId,
      actorName: actor.displayName,
      action: 'transaction.update',
      entityType: 'transaction',
      entityId: txId,
      summary: `更新${transactionTypeLabel(nextType)} ${formatCents(nextAmountCents)}${nextNote ? ` ${nextNote}` : ''}`,
      detail: {
        previousAmountCents: existing.amountCents,
        nextAmountCents,
        isSplit: nextIsSplit,
      },
    });

    const updated = getTransactionById(db, ledgerId, txId);
    if (!updated) {
      throw notFound('账单不存在');
    }
    return updated;
  });
}

export function deleteTransaction(
  db: DatabaseSync,
  ledgerId: string,
  txId: string,
  actor: ActorInfo
): TransactionDto {
  return withTransaction(db, () => {
    const existing = getTransactionById(db, ledgerId, txId);
    if (!existing) {
      throw notFound('账单不存在');
    }

    db.prepare('DELETE FROM transaction_split_payers WHERE transaction_id = ? AND ledger_id = ?').run(txId, ledgerId);
    db.prepare('DELETE FROM transaction_split_participants WHERE transaction_id = ? AND ledger_id = ?').run(txId, ledgerId);
    db.prepare('DELETE FROM transaction_tags WHERE transaction_id = ?').run(txId);
    db.prepare('UPDATE attachments SET transaction_id = NULL WHERE ledger_id = ? AND transaction_id = ?').run(
      ledgerId,
      txId
    );
    db.prepare('DELETE FROM transactions WHERE id = ? AND ledger_id = ?').run(txId, ledgerId);

    recordAuditLog(db, {
      ledgerId,
      actorUserId: actor.userId,
      actorMemberId: actor.memberId,
      actorName: actor.displayName,
      action: 'transaction.delete',
      entityType: 'transaction',
      entityId: txId,
      summary: `删除${transactionTypeLabel(existing.type)} ${formatCents(existing.amountCents)}${existing.note ? ` ${existing.note}` : ''}`,
      detail: {
        type: existing.type,
        amountCents: existing.amountCents,
        isSplit: existing.isSplit,
      },
    });

    return existing;
  });
}

export function computeAccountBalancesMap(db: DatabaseSync, ledgerId: string): Map<string, number> {
  const accounts = db
    .prepare('SELECT id, initial_balance_cents FROM accounts WHERE ledger_id = ?')
    .all(ledgerId) as Array<{ id: string; initial_balance_cents: number }>;

  const balances = new Map<string, bigint>();
  for (const acc of accounts) {
    balances.set(acc.id, BigInt(acc.initial_balance_cents));
  }

  const txRows = db
    .prepare(
      `SELECT type, amount_cents, account_id, from_account_id, to_account_id
       FROM transactions WHERE ledger_id = ?`
    )
    .all(ledgerId) as Array<{
    type: TransactionType;
    amount_cents: number;
    account_id: string | null;
    from_account_id: string | null;
    to_account_id: string | null;
  }>;

  for (const tx of txRows) {
    const amt = BigInt(tx.amount_cents);
    if (tx.type === 'expense' || tx.type === 'reimbursement') {
      if (tx.account_id && balances.has(tx.account_id)) {
        balances.set(tx.account_id, balances.get(tx.account_id)! - amt);
      }
    } else if (tx.type === 'income' || tx.type === 'refund') {
      if (tx.account_id && balances.has(tx.account_id)) {
        balances.set(tx.account_id, balances.get(tx.account_id)! + amt);
      }
    } else if (tx.type === 'transfer') {
      const fromId = tx.from_account_id ?? tx.account_id;
      if (fromId && balances.has(fromId)) {
        balances.set(fromId, balances.get(fromId)! - amt);
      }
      if (tx.to_account_id && balances.has(tx.to_account_id)) {
        balances.set(tx.to_account_id, balances.get(tx.to_account_id)! + amt);
      }
    }
  }

  const out = new Map<string, number>();
  for (const [id, val] of balances.entries()) {
    out.set(id, Number(val));
  }
  return out;
}

export function transactionTypeLabel(type: TransactionType): string {
  switch (type) {
    case 'expense':
      return '支出';
    case 'income':
      return '收入';
    case 'transfer':
      return '转账';
    case 'refund':
      return '退款';
    case 'reimbursement':
      return '报销';
    default:
      return '账单';
  }
}
