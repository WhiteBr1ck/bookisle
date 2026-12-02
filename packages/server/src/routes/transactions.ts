import type { DatabaseSync } from 'node:sqlite';
import type { FastifyInstance } from 'fastify';
import type { MemberRole, ReimbursementStatus, TransactionType } from '@bookisle/core';
import { z } from 'zod';
import { withTransaction } from '../db/database.js';
import { badRequest, notFound } from '../errors.js';
import { recordAuditLog } from '../services/audit.js';
import type { SSEHub } from '../services/sseHub.js';
import {
  computeAccountBalancesMap,
  createTransaction,
  deleteTransaction,
  getTransactionById,
  hydrateTransactionRows,
  updateTransaction,
  type TransactionDto,
} from '../services/transactionService.js';
import {
  monthBounds,
  normalizeEndDateFilter,
  normalizeOccurredAt,
  normalizeStartDateFilter,
  nowIso,
} from '../utils/dates.js';

const txTypeSchema = z.enum(['expense', 'income', 'transfer', 'refund', 'reimbursement']);
const reimbursementStatusSchema = z.enum(['none', 'pending', 'reimbursed']);
const splitModeSchema = z.enum(['equal', 'percentage', 'shares', 'exact']);
const splitDirectionSchema = z.enum(['expense', 'income']);

const splitPayerSchema = z.object({
  memberId: z.string().min(1),
  amountCents: z.number().int().min(0),
});

const splitParticipantSchema = z.object({
  memberId: z.string().min(1),
  basisPoints: z.number().int().min(0).max(10_000).optional(),
  percentBps: z.number().int().min(0).max(10_000).optional(),
  shares: z.number().int().min(0).optional(),
  exactCents: z.number().int().min(0).optional(),
});

const createTxSchema = z.object({
  type: txTypeSchema,
  amountCents: z.number().int().positive('金额必须为大于 0 的整数分'),
  currency: z.string().trim().min(3).max(8).optional(),
  occurredAt: z.string().optional(),
  note: z.string().max(500).optional(),
  categoryId: z.string().nullable().optional(),
  accountId: z.string().nullable().optional(),
  fromAccountId: z.string().nullable().optional(),
  toAccountId: z.string().nullable().optional(),
  relatedTransactionId: z.string().nullable().optional(),
  reimbursementStatus: reimbursementStatusSchema.optional(),
  tagIds: z.array(z.string().min(1)).optional(),
  attachmentIds: z.array(z.string().min(1)).optional(),
  isSplit: z.boolean().optional(),
  splitMode: splitModeSchema.nullable().optional(),
  splitDirection: splitDirectionSchema.nullable().optional(),
  payers: z.array(splitPayerSchema).optional(),
  participants: z.array(splitParticipantSchema).optional(),
  proportionalRefund: z.boolean().optional(),
});

const updateTxSchema = createTxSchema.partial();

const batchEditSchema = z.object({
  transactionIds: z.array(z.string().min(1)).min(1, '请至少选择一笔账单').max(200),
  categoryId: z.string().nullable().optional(),
  addTagIds: z.array(z.string().min(1)).optional(),
  removeTagIds: z.array(z.string().min(1)).optional(),
  occurredAt: z.string().optional(),
  reimbursementStatus: reimbursementStatusSchema.optional(),
  delete: z.boolean().optional(),
});

export function registerTransactionRoutes(
  app: FastifyInstance,
  db: DatabaseSync,
  sseHub: SSEHub,
  guards: {
    requireLedgerRole: (role?: MemberRole) => (req: any, reply: any) => Promise<void>;
  }
): void {
  // Search & Filter Transactions
  app.get(
    '/api/ledgers/:id/transactions',
    { preHandler: [guards.requireLedgerRole('viewer')] },
    async (req) => {
      const ledgerId = req.ledgerContext!.ledger.id;
      const query = req.query as Record<string, string | undefined>;

      const conditions: string[] = ['t.ledger_id = ?'];
      const params: Array<string | number> = [ledgerId];

      if (query.type) {
        conditions.push('t.type = ?');
        params.push(query.type);
      }
      if (query.categoryId) {
        conditions.push('t.category_id = ?');
        params.push(query.categoryId);
      }
      if (query.accountId) {
        conditions.push('(t.account_id = ? OR t.from_account_id = ? OR t.to_account_id = ?)');
        params.push(query.accountId, query.accountId, query.accountId);
      }
      if (query.reimbursementStatus) {
        conditions.push('t.reimbursement_status = ?');
        params.push(query.reimbursementStatus);
      }
      if (query.isSplit === 'true' || query.isSplit === '1') {
        conditions.push('t.is_split = 1');
      } else if (query.isSplit === 'false' || query.isSplit === '0') {
        conditions.push('t.is_split = 0');
      }
      if (query.startDate) {
        conditions.push('t.occurred_at >= ?');
        params.push(normalizeStartDateFilter(query.startDate));
      }
      if (query.endDate) {
        conditions.push('t.occurred_at <= ?');
        params.push(normalizeEndDateFilter(query.endDate));
      }
      if (query.tagId) {
        conditions.push(
          'EXISTS (SELECT 1 FROM transaction_tags tt WHERE tt.transaction_id = t.id AND tt.tag_id = ?)'
        );
        params.push(query.tagId);
      }
      if (query.memberId) {
        conditions.push(
          `(EXISTS (SELECT 1 FROM transaction_split_payers sp WHERE sp.transaction_id = t.id AND sp.ledger_id = ? AND sp.member_id = ?)
            OR EXISTS (SELECT 1 FROM transaction_split_participants pt WHERE pt.transaction_id = t.id AND pt.ledger_id = ? AND pt.member_id = ?))`
        );
        params.push(ledgerId, query.memberId, ledgerId, query.memberId);
      }
      if (query.q && query.q.trim()) {
        const pattern = `%${query.q.trim()}%`;
        conditions.push('(t.note LIKE ? OR COALESCE(c.name, \'\') LIKE ?)');
        params.push(pattern, pattern);
      }

      const whereClause = conditions.join(' AND ');
      const page = Math.max(1, Number.parseInt(query.page ?? '1', 10) || 1);
      const pageSize = Math.min(200, Math.max(1, Number.parseInt(query.pageSize ?? '50', 10) || 50));
      const offset = (page - 1) * pageSize;

      const countRow = db
        .prepare(
          `SELECT COUNT(*) AS cnt
           FROM transactions t
           LEFT JOIN categories c ON c.id = t.category_id
           WHERE ${whereClause}`
        )
        .get(...params) as { cnt: number };

      const total = Number(countRow?.cnt ?? 0);

      const rows = db
        .prepare(
          `SELECT t.*, c.name AS category_name
           FROM transactions t
           LEFT JOIN categories c ON c.id = t.category_id
           WHERE ${whereClause}
           ORDER BY t.occurred_at DESC, t.created_at DESC
           LIMIT ? OFFSET ?`
        )
        .all(...params, pageSize, offset) as any[];

      const items = hydrateTransactionRows(db, ledgerId, rows);
      return {
        items,
        total,
        page,
        pageSize,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      };
    }
  );

  // Create Transaction
  app.post(
    '/api/ledgers/:id/transactions',
    { preHandler: [guards.requireLedgerRole('editor')] },
    async (req, reply) => {
      const parsed = createTxSchema.safeParse(req.body);
      if (!parsed.success) {
        throw badRequest(parsed.error.issues[0]?.message ?? '账单参数有误', 'VALIDATION_ERROR', parsed.error.issues);
      }

      const ctx = req.ledgerContext!;
      const tx = createTransaction(
        db,
        ctx.ledger.id,
        ctx.ledger.currency,
        {
          userId: req.authUser!.id,
          memberId: ctx.member.id,
          displayName: ctx.member.displayName,
        },
        parsed.data
      );

      sseHub.broadcast(ctx.ledger.id, 'transaction.created', { transaction: tx }, req.authUser!.id);
      return reply.status(201).send({ transaction: tx });
    }
  );

  // Batch Edit Transactions (atomic single transaction + audit + SSE)
  app.post(
    '/api/ledgers/:id/transactions/batch-edit',
    { preHandler: [guards.requireLedgerRole('editor')] },
    async (req) => {
      const parsed = batchEditSchema.safeParse(req.body);
      if (!parsed.success) {
        throw badRequest(parsed.error.issues[0]?.message ?? '批量操作参数有误', 'VALIDATION_ERROR');
      }

      const ctx = req.ledgerContext!;
      const ledgerId = ctx.ledger.id;
      const uniqueIds = Array.from(new Set(parsed.data.transactionIds));
      const placeholders = uniqueIds.map(() => '?').join(', ');

      const result = withTransaction(db, () => {
        const foundRows = db
          .prepare(`SELECT id FROM transactions WHERE ledger_id = ? AND id IN (${placeholders})`)
          .all(ledgerId, ...uniqueIds) as Array<{ id: string }>;

        if (foundRows.length !== uniqueIds.length) {
          throw badRequest('部分账单不存在或不属于当前账本', 'BATCH_TX_NOT_FOUND');
        }

        if (parsed.data.delete) {
          db.prepare(
            `DELETE FROM transaction_split_payers WHERE ledger_id = ? AND transaction_id IN (${placeholders})`
          ).run(ledgerId, ...uniqueIds);
          db.prepare(
            `DELETE FROM transaction_split_participants WHERE ledger_id = ? AND transaction_id IN (${placeholders})`
          ).run(ledgerId, ...uniqueIds);
          db.prepare(`DELETE FROM transaction_tags WHERE transaction_id IN (${placeholders})`).run(...uniqueIds);
          db.prepare(
            `UPDATE attachments SET transaction_id = NULL WHERE ledger_id = ? AND transaction_id IN (${placeholders})`
          ).run(ledgerId, ...uniqueIds);
          db.prepare(`DELETE FROM transactions WHERE ledger_id = ? AND id IN (${placeholders})`).run(
            ledgerId,
            ...uniqueIds
          );

          recordAuditLog(db, {
            ledgerId,
            actorUserId: req.authUser!.id,
            actorMemberId: ctx.member.id,
            actorName: ctx.member.displayName,
            action: 'transaction.batch_delete',
            entityType: 'transaction',
            entityId: null,
            summary: `批量删除 ${uniqueIds.length} 笔账单`,
            detail: { transactionIds: uniqueIds },
          });

          return { affectedCount: uniqueIds.length, deleted: true, transactions: [] as TransactionDto[] };
        }

        const updates: string[] = [];
        const updateParams: Array<string | null> = [];

        if (parsed.data.categoryId !== undefined) {
          if (parsed.data.categoryId !== null) {
            const cat = db
              .prepare('SELECT id FROM categories WHERE id = ? AND ledger_id = ?')
              .get(parsed.data.categoryId, ledgerId);
            if (!cat) {
              throw badRequest('目标分类不存在或不属于当前账本');
            }
          }
          updates.push('category_id = ?');
          updateParams.push(parsed.data.categoryId);
        }

        if (parsed.data.occurredAt !== undefined) {
          updates.push('occurred_at = ?');
          updateParams.push(normalizeOccurredAt(parsed.data.occurredAt));
        }

        if (parsed.data.reimbursementStatus !== undefined) {
          updates.push('reimbursement_status = ?');
          updateParams.push(parsed.data.reimbursementStatus);
        }

        const ts = nowIso();
        updates.push('updated_at = ?');
        updateParams.push(ts);

        if (updates.length > 0) {
          db.prepare(
            `UPDATE transactions SET ${updates.join(', ')} WHERE ledger_id = ? AND id IN (${placeholders})`
          ).run(...updateParams, ledgerId, ...uniqueIds);
        }

        if (parsed.data.addTagIds && parsed.data.addTagIds.length > 0) {
          const validAddTags = Array.from(new Set(parsed.data.addTagIds));
          for (const tagId of validAddTags) {
            const tag = db.prepare('SELECT id FROM tags WHERE id = ? AND ledger_id = ?').get(tagId, ledgerId);
            if (!tag) {
              throw badRequest(`标签 ${tagId} 不存在或不属于当前账本`);
            }
          }
          const ins = db.prepare('INSERT OR IGNORE INTO transaction_tags (transaction_id, tag_id) VALUES (?, ?)');
          for (const txId of uniqueIds) {
            for (const tagId of validAddTags) {
              ins.run(txId, tagId);
            }
          }
        }

        if (parsed.data.removeTagIds && parsed.data.removeTagIds.length > 0) {
          const validRemoveTags = Array.from(new Set(parsed.data.removeTagIds));
          const del = db.prepare('DELETE FROM transaction_tags WHERE transaction_id = ? AND tag_id = ?');
          for (const txId of uniqueIds) {
            for (const tagId of validRemoveTags) {
              del.run(txId, tagId);
            }
          }
        }

        recordAuditLog(db, {
          ledgerId,
          actorUserId: req.authUser!.id,
          actorMemberId: ctx.member.id,
          actorName: ctx.member.displayName,
          action: 'transaction.batch_edit',
          entityType: 'transaction',
          entityId: null,
          summary: `批量编辑 ${uniqueIds.length} 笔账单`,
          detail: {
            transactionIds: uniqueIds,
            categoryId: parsed.data.categoryId,
            addTagIds: parsed.data.addTagIds,
            removeTagIds: parsed.data.removeTagIds,
            occurredAt: parsed.data.occurredAt,
            reimbursementStatus: parsed.data.reimbursementStatus,
          },
        });

        const updatedRows = db
          .prepare(
            `SELECT t.*, c.name AS category_name
             FROM transactions t
             LEFT JOIN categories c ON c.id = t.category_id
             WHERE t.ledger_id = ? AND t.id IN (${placeholders})
             ORDER BY t.occurred_at DESC`
          )
          .all(ledgerId, ...uniqueIds) as any[];

        return {
          affectedCount: uniqueIds.length,
          deleted: false,
          transactions: hydrateTransactionRows(db, ledgerId, updatedRows),
        };
      });

      sseHub.broadcast(
        ledgerId,
        'transaction.batch_updated',
        { transactionIds: uniqueIds, deleted: result.deleted, affectedCount: result.affectedCount },
        req.authUser!.id
      );

      return result;
    }
  );

  // Get single Transaction
  app.get(
    '/api/ledgers/:id/transactions/:txId',
    { preHandler: [guards.requireLedgerRole('viewer')] },
    async (req) => {
      const { txId } = req.params as { id: string; txId: string };
      const tx = getTransactionById(db, req.ledgerContext!.ledger.id, txId);
      if (!tx) {
        throw notFound('账单不存在');
      }
      return { transaction: tx };
    }
  );

  // Update single Transaction
  app.patch(
    '/api/ledgers/:id/transactions/:txId',
    { preHandler: [guards.requireLedgerRole('editor')] },
    async (req) => {
      const parsed = updateTxSchema.safeParse(req.body);
      if (!parsed.success) {
        throw badRequest(parsed.error.issues[0]?.message ?? '更新账单参数有误', 'VALIDATION_ERROR');
      }

      const ctx = req.ledgerContext!;
      const { txId } = req.params as { id: string; txId: string };
      const updated = updateTransaction(
        db,
        ctx.ledger.id,
        txId,
        {
          userId: req.authUser!.id,
          memberId: ctx.member.id,
          displayName: ctx.member.displayName,
        },
        parsed.data
      );

      sseHub.broadcast(ctx.ledger.id, 'transaction.updated', { transaction: updated }, req.authUser!.id);
      return { transaction: updated };
    }
  );

  // Delete single Transaction
  app.delete(
    '/api/ledgers/:id/transactions/:txId',
    { preHandler: [guards.requireLedgerRole('editor')] },
    async (req) => {
      const ctx = req.ledgerContext!;
      const { txId } = req.params as { id: string; txId: string };
      deleteTransaction(db, ctx.ledger.id, txId, {
        userId: req.authUser!.id,
        memberId: ctx.member.id,
        displayName: ctx.member.displayName,
      });

      sseHub.broadcast(ctx.ledger.id, 'transaction.deleted', { transactionId: txId }, req.authUser!.id);
      return { ok: true, id: txId };
    }
  );

  // Calendar Aggregation View (supports both ?month=YYYY-MM and ?year=YYYY)
  app.get(
    '/api/ledgers/:id/calendar',
    { preHandler: [guards.requireLedgerRole('viewer')] },
    async (req) => {
      const ledgerId = req.ledgerContext!.ledger.id;
      const query = req.query as { month?: string; year?: string };

      if (query.year !== undefined && query.year.trim() !== '') {
        const yearStr = query.year.trim();
        if (!/^\d{4}$/.test(yearStr)) {
          throw badRequest('year 参数必须为 YYYY 格式', 'INVALID_YEAR');
        }

        const startIso = `${yearStr}-01-01T00:00:00.000Z`;
        const endIso = `${yearStr}-12-31T23:59:59.999Z`;

        const rows = db
          .prepare(
            `SELECT type, amount_cents, occurred_at
             FROM transactions
             WHERE ledger_id = ? AND occurred_at >= ? AND occurred_at <= ?`
          )
          .all(ledgerId, startIso, endIso) as Array<{
          type: TransactionType;
          amount_cents: number;
          occurred_at: string;
        }>;

        const monthBuckets = Array.from({ length: 12 }, (_, idx) => ({
          month: `${yearStr}-${String(idx + 1).padStart(2, '0')}`,
          monthIndex: idx + 1,
          income: 0n,
          expense: 0n,
          count: 0,
        }));

        let totalIncome = 0n;
        let totalExpense = 0n;
        let totalCount = 0;

        for (const r of rows) {
          const monthIdx = Number.parseInt(r.occurred_at.slice(5, 7), 10) - 1;
          const bucket = monthBuckets[monthIdx];
          if (!bucket) continue;

          bucket.count += 1;
          totalCount += 1;
          const amt = BigInt(r.amount_cents);
          if (r.type === 'income' || r.type === 'refund') {
            bucket.income += amt;
            totalIncome += amt;
          } else if (r.type === 'expense' || r.type === 'reimbursement') {
            bucket.expense += amt;
            totalExpense += amt;
          }
        }

        return {
          year: yearStr,
          totalIncomeCents: Number(totalIncome),
          totalExpenseCents: Number(totalExpense),
          totalNetCents: Number(totalIncome - totalExpense),
          totalCount,
          months: monthBuckets.map((b) => ({
            month: b.month,
            monthIndex: b.monthIndex,
            incomeCents: Number(b.income),
            expenseCents: Number(b.expense),
            netCents: Number(b.income - b.expense),
            count: b.count,
          })),
        };
      }

      const targetMonth = query.month?.trim() || new Date().toISOString().slice(0, 7);
      const bounds = monthBounds(targetMonth);

      const rows = db
        .prepare(
          `SELECT t.*, c.name AS category_name
           FROM transactions t
           LEFT JOIN categories c ON c.id = t.category_id
           WHERE t.ledger_id = ? AND t.occurred_at >= ? AND t.occurred_at <= ?
           ORDER BY t.occurred_at ASC, t.created_at ASC`
        )
        .all(ledgerId, bounds.startIso, bounds.endIso) as any[];

      const txs = hydrateTransactionRows(db, ledgerId, rows);

      const dayBuckets = new Map<
        string,
        {
          date: string;
          income: bigint;
          expense: bigint;
          transactions: TransactionDto[];
        }
      >();

      for (let d = 1; d <= bounds.daysInMonth; d++) {
        const dateStr = `${bounds.month}-${String(d).padStart(2, '0')}`;
        dayBuckets.set(dateStr, {
          date: dateStr,
          income: 0n,
          expense: 0n,
          transactions: [],
        });
      }

      let monthIncome = 0n;
      let monthExpense = 0n;

      for (const tx of txs) {
        const dayKey = tx.occurredAt.slice(0, 10);
        const bucket = dayBuckets.get(dayKey);
        if (!bucket) continue;

        bucket.transactions.push(tx);
        const amt = BigInt(tx.amountCents);
        if (tx.type === 'income' || tx.type === 'refund') {
          bucket.income += amt;
          monthIncome += amt;
        } else if (tx.type === 'expense' || tx.type === 'reimbursement') {
          bucket.expense += amt;
          monthExpense += amt;
        }
      }

      const days = Array.from(dayBuckets.values()).map((b) => ({
        date: b.date,
        incomeCents: Number(b.income),
        expenseCents: Number(b.expense),
        netCents: Number(b.income - b.expense),
        count: b.transactions.length,
        transactions: b.transactions,
      }));

      return {
        month: bounds.month,
        totalIncomeCents: Number(monthIncome),
        totalExpenseCents: Number(monthExpense),
        netCents: Number(monthIncome - monthExpense),
        days,
      };
    }
  );

  // Summary View
  app.get(
    '/api/ledgers/:id/summary',
    { preHandler: [guards.requireLedgerRole('viewer')] },
    async (req) => {
      const ledgerId = req.ledgerContext!.ledger.id;
      const query = req.query as { startDate?: string; endDate?: string };

      const conditions: string[] = ['t.ledger_id = ?'];
      const params: string[] = [ledgerId];

      const startIso = query.startDate ? normalizeStartDateFilter(query.startDate) : null;
      const endIso = query.endDate ? normalizeEndDateFilter(query.endDate) : null;

      if (startIso) {
        conditions.push('t.occurred_at >= ?');
        params.push(startIso);
      }
      if (endIso) {
        conditions.push('t.occurred_at <= ?');
        params.push(endIso);
      }

      const rows = db
        .prepare(
          `SELECT t.*, c.name AS category_name, c.color AS category_color, c.icon AS category_icon, c.type AS category_type
           FROM transactions t
           LEFT JOIN categories c ON c.id = t.category_id
           WHERE ${conditions.join(' AND ')}
           ORDER BY t.occurred_at DESC`
        )
        .all(...params) as any[];

      let totalIncome = 0n;
      let totalRefund = 0n;
      let totalExpense = 0n;
      let totalTransfer = 0n;

      const catMap = new Map<
        string,
        {
          categoryId: string | null;
          categoryName: string;
          type: 'expense' | 'income';
          color: string;
          icon: string;
          total: bigint;
          count: number;
        }
      >();

      const pendingReimbRows: any[] = [];
      let pendingReimbTotal = 0n;

      for (const r of rows) {
        const amt = BigInt(r.amount_cents);
        const type = r.type as TransactionType;

        if (type === 'income') {
          totalIncome += amt;
        } else if (type === 'refund') {
          totalRefund += amt;
        } else if (type === 'expense' || type === 'reimbursement') {
          totalExpense += amt;
        } else if (type === 'transfer') {
          totalTransfer += amt;
        }

        if (type !== 'transfer') {
          const catKind: 'expense' | 'income' = type === 'income' || type === 'refund' ? 'income' : 'expense';
          const key = `${catKind}:${r.category_id ?? '__uncategorized__'}`;
          let entry = catMap.get(key);
          if (!entry) {
            entry = {
              categoryId: r.category_id ?? null,
              categoryName: r.category_name ?? '未分类',
              type: catKind,
              color: r.category_color ?? '#64748B',
              icon: r.category_icon ?? 'tag',
              total: 0n,
              count: 0,
            };
            catMap.set(key, entry);
          }
          entry.total += amt;
          entry.count += 1;
        }

        if ((r.reimbursement_status as ReimbursementStatus) === 'pending') {
          pendingReimbRows.push(r);
          pendingReimbTotal += amt;
        }
      }

      const effectiveIncome = totalIncome + totalRefund;
      const byCategory = Array.from(catMap.values())
        .map((c) => {
          const denom = c.type === 'expense' ? totalExpense : effectiveIncome;
          const basisPoints = denom > 0n ? Number((c.total * 10_000n) / denom) : 0;
          return {
            categoryId: c.categoryId,
            categoryName: c.categoryName,
            type: c.type,
            color: c.color,
            icon: c.icon,
            totalCents: Number(c.total),
            count: c.count,
            basisPoints,
          };
        })
        .sort((a, b) => b.totalCents - a.totalCents);

      const balances = computeAccountBalancesMap(db, ledgerId);
      const accountRows = db
        .prepare(
          `SELECT id, name, type, initial_balance_cents, icon, color, is_archived
           FROM accounts WHERE ledger_id = ?
           ORDER BY sort_order ASC, created_at ASC`
        )
        .all(ledgerId) as any[];

      const byAccount = accountRows.map((a) => ({
        accountId: a.id,
        name: a.name,
        type: a.type,
        icon: a.icon,
        color: a.color,
        isArchived: Boolean(a.is_archived),
        initialBalanceCents: Number(a.initial_balance_cents),
        currentBalanceCents: balances.get(a.id) ?? Number(a.initial_balance_cents),
      }));

      return {
        startDate: query.startDate ?? null,
        endDate: query.endDate ?? null,
        totalIncomeCents: Number(effectiveIncome),
        pureIncomeCents: Number(totalIncome),
        totalRefundCents: Number(totalRefund),
        totalExpenseCents: Number(totalExpense),
        totalTransferCents: Number(totalTransfer),
        netCents: Number(effectiveIncome - totalExpense),
        transactionCount: rows.length,
        byCategory,
        byAccount,
        pendingReimbursements: {
          count: pendingReimbRows.length,
          totalCents: Number(pendingReimbTotal),
          transactions: hydrateTransactionRows(db, ledgerId, pendingReimbRows),
        },
      };
    }
  );
}
