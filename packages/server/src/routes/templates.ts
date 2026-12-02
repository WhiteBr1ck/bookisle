import type { DatabaseSync } from 'node:sqlite';
import type { FastifyInstance } from 'fastify';
import type { MemberRole, QuickTemplate, TransactionType } from '@bookisle/core';
import { z } from 'zod';
import { withTransaction } from '../db/database.js';
import { badRequest, notFound } from '../errors.js';
import { recordAuditLog } from '../services/audit.js';
import type { SSEHub } from '../services/sseHub.js';
import { newId } from '../utils/crypto.js';
import { nowIso } from '../utils/dates.js';

const txTypeSchema = z.enum(['expense', 'income', 'transfer', 'refund', 'reimbursement']);

const createTemplateSchema = z.object({
  name: z.string().trim().min(1, '模板名称不能为空').max(60),
  type: txTypeSchema.default('expense'),
  amountCents: z.number().int().positive().nullable().optional(),
  categoryId: z.string().nullable().optional(),
  accountId: z.string().nullable().optional(),
  toAccountId: z.string().nullable().optional(),
  note: z.string().max(300).optional(),
  tagIds: z.array(z.string().min(1)).optional(),
  isSplit: z.boolean().optional(),
  splitConfigJson: z.string().nullable().optional(),
  sortOrder: z.number().int().optional(),
});

const updateTemplateSchema = createTemplateSchema.partial();

const reorderSchema = z.object({
  ids: z.array(z.string().min(1)).min(1),
});

function validateTemplateReferences(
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
  if (refs.type === 'transfer' && refs.accountId && refs.toAccountId && refs.accountId === refs.toAccountId) {
    throw badRequest('转出账户和转入账户不能相同', 'TRANSFER_SAME_ACCOUNT');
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

function mapTemplateRow(row: any): QuickTemplate {
  let tagIds: string[] = [];
  try {
    tagIds = JSON.parse(row.tag_ids_json || '[]');
  } catch {
    tagIds = [];
  }
  return {
    id: row.id,
    ledgerId: row.ledger_id,
    name: row.name,
    type: row.type,
    amountCents: row.amount_cents === null ? null : Number(row.amount_cents),
    categoryId: row.category_id,
    accountId: row.account_id,
    toAccountId: row.to_account_id,
    note: row.note,
    tagIds,
    isSplit: Boolean(row.is_split),
    splitConfigJson: row.split_config_json,
    sortOrder: Number(row.sort_order),
    createdBy: row.created_by_user_id,
    createdAt: row.created_at,
  };
}

export function registerTemplateRoutes(
  app: FastifyInstance,
  db: DatabaseSync,
  sseHub: SSEHub,
  guards: {
    requireLedgerRole: (role?: MemberRole) => (req: any, reply: any) => Promise<void>;
  }
): void {
  app.get(
    '/api/ledgers/:id/templates',
    { preHandler: [guards.requireLedgerRole('viewer')] },
    async (req) => {
      const ledgerId = req.ledgerContext!.ledger.id;
      const rows = db
        .prepare('SELECT * FROM quick_templates WHERE ledger_id = ? ORDER BY sort_order ASC, created_at ASC')
        .all(ledgerId) as any[];
      return { templates: rows.map(mapTemplateRow) };
    }
  );

  app.post(
    '/api/ledgers/:id/templates',
    { preHandler: [guards.requireLedgerRole('editor')] },
    async (req, reply) => {
      const parsed = createTemplateSchema.safeParse(req.body);
      if (!parsed.success) {
        throw badRequest(parsed.error.issues[0]?.message ?? '快捷模板参数有误', 'VALIDATION_ERROR');
      }

      const ctx = req.ledgerContext!;
      const ledgerId = ctx.ledger.id;
      const tagIds = Array.from(new Set(parsed.data.tagIds ?? []));

      validateTemplateReferences(db, ledgerId, {
        type: parsed.data.type,
        categoryId: parsed.data.categoryId ?? null,
        accountId: parsed.data.accountId ?? null,
        toAccountId: parsed.data.toAccountId ?? null,
        tagIds,
        isSplit: Boolean(parsed.data.isSplit),
        splitConfigJson: parsed.data.splitConfigJson ?? null,
      });

      const templateId = newId();
      const ts = nowIso();
      const maxOrderRow = db
        .prepare('SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM quick_templates WHERE ledger_id = ?')
        .get(ledgerId) as { max_order: number };
      const sortOrder = parsed.data.sortOrder ?? Number(maxOrderRow?.max_order ?? -1) + 1;

      withTransaction(db, () => {
        db.prepare(
          `INSERT INTO quick_templates (
            id, ledger_id, name, type, amount_cents, category_id, account_id, to_account_id,
            note, tag_ids_json, is_split, split_config_json, sort_order, created_by_user_id, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          templateId,
          ledgerId,
          parsed.data.name,
          parsed.data.type,
          parsed.data.amountCents ?? null,
          parsed.data.categoryId ?? null,
          parsed.data.accountId ?? null,
          parsed.data.toAccountId ?? null,
          (parsed.data.note ?? '').trim(),
          JSON.stringify(tagIds),
          parsed.data.isSplit ? 1 : 0,
          parsed.data.splitConfigJson ?? null,
          sortOrder,
          req.authUser!.id,
          ts,
          ts
        );

        recordAuditLog(db, {
          ledgerId,
          actorUserId: req.authUser!.id,
          actorMemberId: ctx.member.id,
          actorName: ctx.member.displayName,
          action: 'template.create',
          entityType: 'template',
          entityId: templateId,
          summary: `新增快捷模板「${parsed.data.name}」`,
        });
      });

      const row = db.prepare('SELECT * FROM quick_templates WHERE id = ?').get(templateId);
      const template = mapTemplateRow(row);
      sseHub.broadcast(ledgerId, 'template.changed', { action: 'created', template }, req.authUser!.id);
      return reply.status(201).send({ template });
    }
  );

  app.put(
    '/api/ledgers/:id/templates/reorder',
    { preHandler: [guards.requireLedgerRole('editor')] },
    async (req) => {
      const parsed = reorderSchema.safeParse(req.body);
      if (!parsed.success) {
        throw badRequest('请提供有效的模板排序 ID 列表', 'VALIDATION_ERROR');
      }
      const ledgerId = req.ledgerContext!.ledger.id;
      const ts = nowIso();

      withTransaction(db, () => {
        const stmt = db.prepare(
          'UPDATE quick_templates SET sort_order = ?, updated_at = ? WHERE id = ? AND ledger_id = ?'
        );
        parsed.data.ids.forEach((tplId, index) => {
          stmt.run(index, ts, tplId, ledgerId);
        });
      });

      sseHub.broadcast(ledgerId, 'template.changed', { action: 'reordered', ids: parsed.data.ids }, req.authUser!.id);
      return { ok: true };
    }
  );

  app.patch(
    '/api/ledgers/:id/templates/:templateId',
    { preHandler: [guards.requireLedgerRole('editor')] },
    async (req) => {
      const parsed = updateTemplateSchema.safeParse(req.body);
      if (!parsed.success) {
        throw badRequest(parsed.error.issues[0]?.message ?? '更新快捷模板参数有误', 'VALIDATION_ERROR');
      }

      const ctx = req.ledgerContext!;
      const ledgerId = ctx.ledger.id;
      const { templateId } = req.params as { id: string; templateId: string };
      const existing = db
        .prepare('SELECT * FROM quick_templates WHERE id = ? AND ledger_id = ?')
        .get(templateId, ledgerId) as any;
      if (!existing) {
        throw notFound('快捷模板不存在');
      }

      const nextName = parsed.data.name ?? existing.name;
      const nextType: TransactionType = parsed.data.type ?? existing.type;
      const nextAmount = parsed.data.amountCents !== undefined ? parsed.data.amountCents : existing.amount_cents;
      const nextCat: string | null =
        parsed.data.categoryId !== undefined ? parsed.data.categoryId : existing.category_id;
      const nextAcc: string | null =
        parsed.data.accountId !== undefined ? parsed.data.accountId : existing.account_id;
      const nextToAcc: string | null =
        parsed.data.toAccountId !== undefined ? parsed.data.toAccountId : existing.to_account_id;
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
      const nextSortOrder = parsed.data.sortOrder ?? Number(existing.sort_order);

      validateTemplateReferences(db, ledgerId, {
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
          `UPDATE quick_templates SET
            name = ?, type = ?, amount_cents = ?, category_id = ?, account_id = ?, to_account_id = ?,
            note = ?, tag_ids_json = ?, is_split = ?, split_config_json = ?, sort_order = ?, updated_at = ?
           WHERE id = ? AND ledger_id = ?`
        ).run(
          nextName,
          nextType,
          nextAmount,
          nextCat,
          nextAcc,
          nextToAcc,
          nextNote,
          nextTagsJson,
          nextIsSplit,
          nextSplitJson,
          nextSortOrder,
          ts,
          templateId,
          ledgerId
        );

        recordAuditLog(db, {
          ledgerId,
          actorUserId: req.authUser!.id,
          actorMemberId: ctx.member.id,
          actorName: ctx.member.displayName,
          action: 'template.update',
          entityType: 'template',
          entityId: templateId,
          summary: `更新快捷模板「${nextName}」`,
        });
      });

      const row = db.prepare('SELECT * FROM quick_templates WHERE id = ?').get(templateId);
      const template = mapTemplateRow(row);
      sseHub.broadcast(ledgerId, 'template.changed', { action: 'updated', template }, req.authUser!.id);
      return { template };
    }
  );

  app.delete(
    '/api/ledgers/:id/templates/:templateId',
    { preHandler: [guards.requireLedgerRole('editor')] },
    async (req) => {
      const ctx = req.ledgerContext!;
      const ledgerId = ctx.ledger.id;
      const { templateId } = req.params as { id: string; templateId: string };
      const existing = db
        .prepare('SELECT id, name FROM quick_templates WHERE id = ? AND ledger_id = ?')
        .get(templateId, ledgerId) as { id: string; name: string } | undefined;
      if (!existing) {
        throw notFound('快捷模板不存在');
      }

      withTransaction(db, () => {
        db.prepare('DELETE FROM quick_templates WHERE id = ? AND ledger_id = ?').run(templateId, ledgerId);
        recordAuditLog(db, {
          ledgerId,
          actorUserId: req.authUser!.id,
          actorMemberId: ctx.member.id,
          actorName: ctx.member.displayName,
          action: 'template.delete',
          entityType: 'template',
          entityId: templateId,
          summary: `删除快捷模板「${existing.name}」`,
        });
      });

      sseHub.broadcast(ledgerId, 'template.changed', { action: 'deleted', templateId }, req.authUser!.id);
      return { ok: true, id: templateId };
    }
  );
}
