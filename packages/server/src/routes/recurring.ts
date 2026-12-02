import type { DatabaseSync } from 'node:sqlite';
import type { FastifyInstance } from 'fastify';
import type { MemberRole, TransactionType } from '@bookisle/core';
import { z } from 'zod';
import { withTransaction } from '../db/database.js';
import { badRequest, notFound } from '../errors.js';
import { recordAuditLog } from '../services/audit.js';
import { mapRecurringRow, runDueRecurringRulesForLedger } from '../services/recurringService.js';
import type { SSEHub } from '../services/sseHub.js';
import { newId } from '../utils/crypto.js';
import { isDateOnly, nowIso } from '../utils/dates.js';

const txTypeSchema = z.enum(['expense', 'income', 'transfer', 'refund', 'reimbursement']);
const frequencySchema = z.enum(['daily', 'weekly', 'monthly', 'yearly']);
const dateOnlySchema = z.string().refine(isDateOnly, '日期必须为 YYYY-MM-DD 格式');

const createRecurringSchema = z.object({
  name: z.string().trim().min(1, '周期规则名称不能为空').max(80),
  type: txTypeSchema.default('expense'),
  amountCents: z.number().int().positive('金额必须为大于 0 的整数分'),
  categoryId: z.string().nullable().optional(),
  accountId: z.string().nullable().optional(),
  toAccountId: z.string().nullable().optional(),
  frequency: frequencySchema,
  interval: z.number().int().min(1).max(365).default(1),
  dayOfMonth: z.number().int().min(1).max(31).nullable().optional(),
  dayOfWeek: z.number().int().min(0).max(6).nullable().optional(),
  nextRunDate: dateOnlySchema,
  endDate: dateOnlySchema.nullable().optional(),
  isActive: z.boolean().default(true),
  note: z.string().max(400).optional(),
  tagIds: z.array(z.string().min(1)).optional(),
  isSplit: z.boolean().optional(),
  splitConfigJson: z.string().nullable().optional(),
});

const updateRecurringSchema = createRecurringSchema.partial();

const runDueSchema = z.object({
  upToDate: dateOnlySchema.optional(),
});

function validateRecurringReferences(
  db: DatabaseSync,
  ledgerId: string,
  refs: {
    type: TransactionType;
    categoryId: string | null;
    accountId: string | null;
    toAccountId: string | null;
    tagIds: string[];
    isSplit: boolean;
    splitConfigJson: string | null;
  }
): void {
  if (refs.categoryId) {
    const cat = db
      .prepare('SELECT id FROM categories WHERE id = ? AND ledger_id = ?')
      .get(refs.categoryId, ledgerId);
    if (!cat) throw badRequest('指定分类不存在或不属于当前账本', 'INVALID_CATEGORY');
  }
  if (refs.accountId) {
    const acc = db
      .prepare('SELECT id FROM accounts WHERE id = ? AND ledger_id = ?')
      .get(refs.accountId, ledgerId);
    if (!acc) throw badRequest('指定账户不存在或不属于当前账本', 'INVALID_ACCOUNT');
  }
  if (refs.toAccountId) {
    const acc = db
      .prepare('SELECT id FROM accounts WHERE id = ? AND ledger_id = ?')
      .get(refs.toAccountId, ledgerId);
    if (!acc) throw badRequest('指定转入账户不存在或不属于当前账本', 'INVALID_ACCOUNT');
  }
  if (refs.type === 'transfer') {
    if (!refs.accountId || !refs.toAccountId) {
      throw badRequest('转账类型的周期账单必须指定转出账户与转入账户', 'TRANSFER_ACCOUNTS_REQUIRED');
    }
    if (refs.accountId === refs.toAccountId) {
      throw badRequest('转出账户和转入账户不能相同', 'TRANSFER_SAME_ACCOUNT');
    }
  }
  for (const tagId of refs.tagIds) {
    const tag = db
      .prepare('SELECT id FROM tags WHERE id = ? AND ledger_id = ?')
      .get(tagId, ledgerId);
    if (!tag) throw badRequest(`标签 ${tagId} 不存在或不属于当前账本`, 'INVALID_TAG');
  }
  if (refs.isSplit && refs.splitConfigJson) {
    let parsedSplit: { payers?: Array<{ memberId?: string }>; participants?: Array<{ memberId?: string }> };
    try {
      parsedSplit = JSON.parse(refs.splitConfigJson);
    } catch {
      throw badRequest('分账配置 JSON 格式无效', 'INVALID_SPLIT_CONFIG');
    }
    const memberIds = new Set<string>();
    for (const p of parsedSplit.payers ?? []) {
      if (p?.memberId) memberIds.add(p.memberId);
    }
    for (const p of parsedSplit.participants ?? []) {
      if (p?.memberId) memberIds.add(p.memberId);
    }
    for (const memberId of memberIds) {
      const m = db
        .prepare("SELECT id FROM ledger_members WHERE id = ? AND ledger_id = ? AND status = 'active'")
        .get(memberId, ledgerId);
      if (!m) throw badRequest(`成员 ${memberId} 不存在或不属于当前账本`, 'INVALID_MEMBER');
    }
  }
}

export function registerRecurringRoutes(
  app: FastifyInstance,
  db: DatabaseSync,
  sseHub: SSEHub,
  guards: {
    requireLedgerRole: (role?: MemberRole) => (req: any, reply: any) => Promise<void>;
  }
): void {
  app.get(
    '/api/ledgers/:id/recurring',
    { preHandler: [guards.requireLedgerRole('viewer')] },
    async (req) => {
      const ledgerId = req.ledgerContext!.ledger.id;
      const rows = db
        .prepare('SELECT * FROM recurring_rules WHERE ledger_id = ? ORDER BY next_run_date ASC, created_at ASC')
        .all(ledgerId) as any[];
      return { rules: rows.map(mapRecurringRow) };
    }
  );

  app.post(
    '/api/ledgers/:id/recurring',
    { preHandler: [guards.requireLedgerRole('editor')] },
    async (req, reply) => {
      const parsed = createRecurringSchema.safeParse(req.body);
      if (!parsed.success) {
        throw badRequest(parsed.error.issues[0]?.message ?? '周期账单参数有误', 'VALIDATION_ERROR');
      }

      const ctx = req.ledgerContext!;
      const ledgerId = ctx.ledger.id;
      const tagIds = Array.from(new Set(parsed.data.tagIds ?? []));

      validateRecurringReferences(db, ledgerId, {
        type: parsed.data.type,
        categoryId: parsed.data.categoryId ?? null,
        accountId: parsed.data.accountId ?? null,
        toAccountId: parsed.data.toAccountId ?? null,
        tagIds,
        isSplit: Boolean(parsed.data.isSplit),
        splitConfigJson: parsed.data.splitConfigJson ?? null,
      });

      const ruleId = newId();
      const ts = nowIso();

      withTransaction(db, () => {
        db.prepare(
          `INSERT INTO recurring_rules (
            id, ledger_id, name, type, amount_cents, category_id, account_id, to_account_id,
            frequency, interval_count, day_of_month, day_of_week, next_run_date, end_date,
            is_active, note, tag_ids_json, is_split, split_config_json, last_run_at,
            created_by_user_id, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`
        ).run(
          ruleId,
          ledgerId,
          parsed.data.name,
          parsed.data.type,
          parsed.data.amountCents,
          parsed.data.categoryId ?? null,
          parsed.data.accountId ?? null,
          parsed.data.toAccountId ?? null,
          parsed.data.frequency,
          parsed.data.interval,
          parsed.data.dayOfMonth ?? null,
          parsed.data.dayOfWeek ?? null,
          parsed.data.nextRunDate,
          parsed.data.endDate ?? null,
          parsed.data.isActive ? 1 : 0,
          (parsed.data.note ?? '').trim(),
          JSON.stringify(tagIds),
          parsed.data.isSplit ? 1 : 0,
          parsed.data.splitConfigJson ?? null,
          req.authUser!.id,
          ts,
          ts
        );

        recordAuditLog(db, {
          ledgerId,
          actorUserId: req.authUser!.id,
          actorMemberId: ctx.member.id,
          actorName: ctx.member.displayName,
          action: 'recurring.create',
          entityType: 'recurring',
          entityId: ruleId,
          summary: `新增周期账单「${parsed.data.name}」`,
          detail: { frequency: parsed.data.frequency, amountCents: parsed.data.amountCents },
        });
      });

      const row = db.prepare('SELECT * FROM recurring_rules WHERE id = ?').get(ruleId) as any;
      const rule = mapRecurringRow(row);
      sseHub.broadcast(ledgerId, 'recurring.changed', { action: 'created', rule }, req.authUser!.id);
      return reply.status(201).send({ rule });
    }
  );

  app.patch(
    '/api/ledgers/:id/recurring/:ruleId',
    { preHandler: [guards.requireLedgerRole('editor')] },
    async (req) => {
      const parsed = updateRecurringSchema.safeParse(req.body);
      if (!parsed.success) {
        throw badRequest(parsed.error.issues[0]?.message ?? '更新周期账单参数有误', 'VALIDATION_ERROR');
      }

      const ctx = req.ledgerContext!;
      const ledgerId = ctx.ledger.id;
      const { ruleId } = req.params as { id: string; ruleId: string };
      const existing = db
        .prepare('SELECT * FROM recurring_rules WHERE id = ? AND ledger_id = ?')
        .get(ruleId, ledgerId) as any;
      if (!existing) {
        throw notFound('周期规则不存在');
      }

      const nextName = parsed.data.name ?? existing.name;
      const nextType: TransactionType = parsed.data.type ?? existing.type;
      const nextAmount = parsed.data.amountCents ?? Number(existing.amount_cents);
      const nextCat: string | null =
        parsed.data.categoryId !== undefined ? parsed.data.categoryId : existing.category_id;
      const nextAcc: string | null =
        parsed.data.accountId !== undefined ? parsed.data.accountId : existing.account_id;
      const nextToAcc: string | null =
        parsed.data.toAccountId !== undefined ? parsed.data.toAccountId : existing.to_account_id;
      const nextFreq = parsed.data.frequency ?? existing.frequency;
      const nextInterval = parsed.data.interval ?? Number(existing.interval_count);
      const nextDom = parsed.data.dayOfMonth !== undefined ? parsed.data.dayOfMonth : existing.day_of_month;
      const nextDow = parsed.data.dayOfWeek !== undefined ? parsed.data.dayOfWeek : existing.day_of_week;
      const nextRunDate = parsed.data.nextRunDate ?? existing.next_run_date;
      const nextEndDate = parsed.data.endDate !== undefined ? parsed.data.endDate : existing.end_date;
      const nextActive = parsed.data.isActive !== undefined ? (parsed.data.isActive ? 1 : 0) : existing.is_active;
      const nextNote = parsed.data.note !== undefined ? parsed.data.note.trim() : existing.note;

      let existingTagIds: string[] = [];
      try {
        existingTagIds = JSON.parse(existing.tag_ids_json || '[]');
      } catch {
        existingTagIds = [];
      }
      const nextTagIds =
        parsed.data.tagIds !== undefined ? Array.from(new Set(parsed.data.tagIds)) : existingTagIds;
      const nextTagsJson = JSON.stringify(nextTagIds);

      const nextIsSplitBool = parsed.data.isSplit !== undefined ? parsed.data.isSplit : Boolean(existing.is_split);
      const nextIsSplit = nextIsSplitBool ? 1 : 0;
      const nextSplitJson: string | null =
        parsed.data.splitConfigJson !== undefined ? parsed.data.splitConfigJson : existing.split_config_json;

      validateRecurringReferences(db, ledgerId, {
        type: nextType,
        categoryId: nextCat,
        accountId: nextAcc,
        toAccountId: nextToAcc,
        tagIds: parsed.data.tagIds !== undefined ? nextTagIds : [],
        isSplit: nextIsSplitBool,
        splitConfigJson: parsed.data.splitConfigJson !== undefined ? nextSplitJson : null,
      });

      const ts = nowIso();

      withTransaction(db, () => {
        db.prepare(
          `UPDATE recurring_rules SET
            name = ?, type = ?, amount_cents = ?, category_id = ?, account_id = ?, to_account_id = ?,
            frequency = ?, interval_count = ?, day_of_month = ?, day_of_week = ?,
            next_run_date = ?, end_date = ?, is_active = ?, note = ?, tag_ids_json = ?,
            is_split = ?, split_config_json = ?, updated_at = ?
           WHERE id = ? AND ledger_id = ?`
        ).run(
          nextName,
          nextType,
          nextAmount,
          nextCat,
          nextAcc,
          nextToAcc,
          nextFreq,
          nextInterval,
          nextDom,
          nextDow,
          nextRunDate,
          nextEndDate,
          nextActive,
          nextNote,
          nextTagsJson,
          nextIsSplit,
          nextSplitJson,
          ts,
          ruleId,
          ledgerId
        );

        recordAuditLog(db, {
          ledgerId,
          actorUserId: req.authUser!.id,
          actorMemberId: ctx.member.id,
          actorName: ctx.member.displayName,
          action: 'recurring.update',
          entityType: 'recurring',
          entityId: ruleId,
          summary: `更新周期账单「${nextName}」`,
        });
      });

      const row = db.prepare('SELECT * FROM recurring_rules WHERE id = ?').get(ruleId) as any;
      const rule = mapRecurringRow(row);
      sseHub.broadcast(ledgerId, 'recurring.changed', { action: 'updated', rule }, req.authUser!.id);
      return { rule };
    }
  );

  app.delete(
    '/api/ledgers/:id/recurring/:ruleId',
    { preHandler: [guards.requireLedgerRole('editor')] },
    async (req) => {
      const ctx = req.ledgerContext!;
      const ledgerId = ctx.ledger.id;
      const { ruleId } = req.params as { id: string; ruleId: string };
      const existing = db
        .prepare('SELECT id, name FROM recurring_rules WHERE id = ? AND ledger_id = ?')
        .get(ruleId, ledgerId) as { id: string; name: string } | undefined;
      if (!existing) {
        throw notFound('周期规则不存在');
      }

      withTransaction(db, () => {
        db.prepare('DELETE FROM recurring_rules WHERE id = ? AND ledger_id = ?').run(ruleId, ledgerId);
        recordAuditLog(db, {
          ledgerId,
          actorUserId: req.authUser!.id,
          actorMemberId: ctx.member.id,
          actorName: ctx.member.displayName,
          action: 'recurring.delete',
          entityType: 'recurring',
          entityId: ruleId,
          summary: `删除周期账单「${existing.name}」`,
        });
      });

      sseHub.broadcast(ledgerId, 'recurring.changed', { action: 'deleted', ruleId }, req.authUser!.id);
      return { ok: true, id: ruleId };
    }
  );

  // Idempotent run-due endpoint
  app.post(
    '/api/ledgers/:id/recurring/run-due',
    { preHandler: [guards.requireLedgerRole('editor')] },
    async (req) => {
      const parsed = runDueSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw badRequest(parsed.error.issues[0]?.message ?? '参数有误', 'VALIDATION_ERROR');
      }

      const ctx = req.ledgerContext!;
      return runDueRecurringRulesForLedger(db, ctx.ledger.id, sseHub, {
        upToDate: parsed.data.upToDate,
        actor: {
          userId: req.authUser!.id,
          memberId: ctx.member.id,
          displayName: ctx.member.displayName,
        },
      });
    }
  );
}
