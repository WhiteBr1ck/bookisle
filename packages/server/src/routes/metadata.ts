import type { DatabaseSync } from 'node:sqlite';
import type { FastifyInstance } from 'fastify';
import type { MemberRole } from '@bookisle/core';
import { z } from 'zod';
import { withTransaction } from '../db/database.js';
import { badRequest, conflict, notFound } from '../errors.js';
import { recordAuditLog } from '../services/audit.js';
import type { SSEHub } from '../services/sseHub.js';
import { computeAccountBalancesMap } from '../services/transactionService.js';
import { newId } from '../utils/crypto.js';
import { nowIso } from '../utils/dates.js';

const accountTypeSchema = z.enum(['cash', 'bank', 'alipay', 'wechat', 'credit', 'investment', 'other']);
const categoryTypeSchema = z.enum(['expense', 'income']);

const createAccountSchema = z.object({
  name: z.string().trim().min(1, '账户名称不能为空').max(40),
  type: accountTypeSchema.default('cash'),
  initialBalanceCents: z.number().int().safe().default(0),
  icon: z.string().trim().max(40).optional(),
  color: z.string().trim().max(24).optional(),
  sortOrder: z.number().int().optional(),
});

const updateAccountSchema = z.object({
  name: z.string().trim().min(1).max(40).optional(),
  type: accountTypeSchema.optional(),
  initialBalanceCents: z.number().int().safe().optional(),
  icon: z.string().trim().max(40).optional(),
  color: z.string().trim().max(24).optional(),
  sortOrder: z.number().int().optional(),
  isArchived: z.boolean().optional(),
});

const createCategorySchema = z
  .object({
    name: z.string().trim().min(1, '分类名称不能为空').max(40),
    type: categoryTypeSchema.optional(),
    kind: categoryTypeSchema.optional(),
    icon: z.string().trim().max(40).optional(),
    color: z.string().trim().max(24).optional(),
    parentId: z.string().nullable().optional(),
    sortOrder: z.number().int().optional(),
  })
  .refine((d) => Boolean(d.type || d.kind), { message: '请指定分类类型 (expense 或 income)' });

const updateCategorySchema = z.object({
  name: z.string().trim().min(1).max(40).optional(),
  type: categoryTypeSchema.optional(),
  kind: categoryTypeSchema.optional(),
  icon: z.string().trim().max(40).optional(),
  color: z.string().trim().max(24).optional(),
  parentId: z.string().nullable().optional(),
  sortOrder: z.number().int().optional(),
});

const reorderSchema = z.object({
  ids: z.array(z.string().min(1)).min(1),
});

const createTagSchema = z.object({
  name: z.string().trim().min(1, '标签名称不能为空').max(30),
  color: z.string().trim().max(24).optional(),
});

const updateTagSchema = z.object({
  name: z.string().trim().min(1).max(30).optional(),
  color: z.string().trim().max(24).optional(),
});

export function registerMetadataRoutes(
  app: FastifyInstance,
  db: DatabaseSync,
  sseHub: SSEHub,
  guards: {
    requireLedgerRole: (role?: MemberRole) => (req: any, reply: any) => Promise<void>;
  }
): void {
  // === ACCOUNTS ===
  app.get(
    '/api/ledgers/:id/accounts',
    { preHandler: [guards.requireLedgerRole('viewer')] },
    async (req) => {
      const ledgerId = req.ledgerContext!.ledger.id;
      const balances = computeAccountBalancesMap(db, ledgerId);
      const rows = db
        .prepare(
          `SELECT id, ledger_id, name, type, initial_balance_cents, icon, color, sort_order, is_archived, created_at
           FROM accounts WHERE ledger_id = ?
           ORDER BY sort_order ASC, created_at ASC`
        )
        .all(ledgerId) as any[];

      return {
        accounts: rows.map((a) => ({
          id: a.id,
          ledgerId: a.ledger_id,
          name: a.name,
          type: a.type,
          initialBalanceCents: Number(a.initial_balance_cents),
          currentBalanceCents: balances.get(a.id) ?? Number(a.initial_balance_cents),
          icon: a.icon,
          color: a.color,
          sortOrder: Number(a.sort_order),
          isArchived: Boolean(a.is_archived),
          createdAt: a.created_at,
        })),
      };
    }
  );

  app.post(
    '/api/ledgers/:id/accounts',
    { preHandler: [guards.requireLedgerRole('admin')] },
    async (req, reply) => {
      const parsed = createAccountSchema.safeParse(req.body);
      if (!parsed.success) {
        throw badRequest(parsed.error.issues[0]?.message ?? '账户参数有误', 'VALIDATION_ERROR');
      }

      const ctx = req.ledgerContext!;
      const ledgerId = ctx.ledger.id;
      const accountId = newId();
      const ts = nowIso();
      const maxOrderRow = db
        .prepare('SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM accounts WHERE ledger_id = ?')
        .get(ledgerId) as { max_order: number };
      const sortOrder = parsed.data.sortOrder ?? Number(maxOrderRow?.max_order ?? -1) + 1;

      withTransaction(db, () => {
        db.prepare(
          `INSERT INTO accounts (
            id, ledger_id, name, type, initial_balance_cents, icon, color, sort_order, is_archived, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
        ).run(
          accountId,
          ledgerId,
          parsed.data.name,
          parsed.data.type,
          parsed.data.initialBalanceCents,
          parsed.data.icon ?? 'wallet',
          parsed.data.color ?? '#0F766E',
          sortOrder,
          ts,
          ts
        );

        recordAuditLog(db, {
          ledgerId,
          actorUserId: req.authUser!.id,
          actorMemberId: ctx.member.id,
          actorName: ctx.member.displayName,
          action: 'account.create',
          entityType: 'account',
          entityId: accountId,
          summary: `新增账户「${parsed.data.name}」`,
          detail: { type: parsed.data.type, initialBalanceCents: parsed.data.initialBalanceCents },
        });
      });

      const account = {
        id: accountId,
        ledgerId,
        name: parsed.data.name,
        type: parsed.data.type,
        initialBalanceCents: parsed.data.initialBalanceCents,
        currentBalanceCents: parsed.data.initialBalanceCents,
        icon: parsed.data.icon ?? 'wallet',
        color: parsed.data.color ?? '#0F766E',
        sortOrder,
        isArchived: false,
        createdAt: ts,
      };
      sseHub.broadcast(ledgerId, 'account.changed', { action: 'created', account }, req.authUser!.id);
      return reply.status(201).send({ account });
    }
  );

  app.put(
    '/api/ledgers/:id/accounts/reorder',
    { preHandler: [guards.requireLedgerRole('admin')] },
    async (req) => {
      const parsed = reorderSchema.safeParse(req.body);
      if (!parsed.success) {
        throw badRequest('请提供有效的账户排序 ID 列表', 'VALIDATION_ERROR');
      }
      const ledgerId = req.ledgerContext!.ledger.id;
      const ts = nowIso();

      withTransaction(db, () => {
        const stmt = db.prepare(
          'UPDATE accounts SET sort_order = ?, updated_at = ? WHERE id = ? AND ledger_id = ?'
        );
        parsed.data.ids.forEach((accId, index) => {
          stmt.run(index, ts, accId, ledgerId);
        });
      });

      sseHub.broadcast(ledgerId, 'account.changed', { action: 'reordered', ids: parsed.data.ids }, req.authUser!.id);
      return { ok: true };
    }
  );

  app.patch(
    '/api/ledgers/:id/accounts/:accountId',
    { preHandler: [guards.requireLedgerRole('admin')] },
    async (req) => {
      const parsed = updateAccountSchema.safeParse(req.body);
      if (!parsed.success) {
        throw badRequest(parsed.error.issues[0]?.message ?? '更新账户参数有误', 'VALIDATION_ERROR');
      }

      const ctx = req.ledgerContext!;
      const ledgerId = ctx.ledger.id;
      const { accountId } = req.params as { id: string; accountId: string };
      const existing = db
        .prepare('SELECT * FROM accounts WHERE id = ? AND ledger_id = ?')
        .get(accountId, ledgerId) as any;
      if (!existing) {
        throw notFound('账户不存在');
      }

      const nextName = parsed.data.name ?? existing.name;
      const nextType = parsed.data.type ?? existing.type;
      const nextInitial = parsed.data.initialBalanceCents ?? Number(existing.initial_balance_cents);
      const nextIcon = parsed.data.icon ?? existing.icon;
      const nextColor = parsed.data.color ?? existing.color;
      const nextSortOrder = parsed.data.sortOrder ?? Number(existing.sort_order);
      const nextArchived = parsed.data.isArchived !== undefined ? (parsed.data.isArchived ? 1 : 0) : existing.is_archived;
      const ts = nowIso();

      withTransaction(db, () => {
        db.prepare(
          `UPDATE accounts
           SET name = ?, type = ?, initial_balance_cents = ?, icon = ?, color = ?, sort_order = ?, is_archived = ?, updated_at = ?
           WHERE id = ? AND ledger_id = ?`
        ).run(nextName, nextType, nextInitial, nextIcon, nextColor, nextSortOrder, nextArchived, ts, accountId, ledgerId);

        recordAuditLog(db, {
          ledgerId,
          actorUserId: req.authUser!.id,
          actorMemberId: ctx.member.id,
          actorName: ctx.member.displayName,
          action: 'account.update',
          entityType: 'account',
          entityId: accountId,
          summary: `更新账户「${nextName}」`,
        });
      });

      const balances = computeAccountBalancesMap(db, ledgerId);
      const account = {
        id: accountId,
        ledgerId,
        name: nextName,
        type: nextType,
        initialBalanceCents: nextInitial,
        currentBalanceCents: balances.get(accountId) ?? nextInitial,
        icon: nextIcon,
        color: nextColor,
        sortOrder: nextSortOrder,
        isArchived: Boolean(nextArchived),
        createdAt: existing.created_at,
      };
      sseHub.broadcast(ledgerId, 'account.changed', { action: 'updated', account }, req.authUser!.id);
      return { account };
    }
  );

  app.delete(
    '/api/ledgers/:id/accounts/:accountId',
    { preHandler: [guards.requireLedgerRole('admin')] },
    async (req) => {
      const ctx = req.ledgerContext!;
      const ledgerId = ctx.ledger.id;
      const { accountId } = req.params as { id: string; accountId: string };
      const existing = db
        .prepare('SELECT id, name FROM accounts WHERE id = ? AND ledger_id = ?')
        .get(accountId, ledgerId) as { id: string; name: string } | undefined;
      if (!existing) {
        throw notFound('账户不存在');
      }

      withTransaction(db, () => {
        db.prepare('DELETE FROM accounts WHERE id = ? AND ledger_id = ?').run(accountId, ledgerId);
        recordAuditLog(db, {
          ledgerId,
          actorUserId: req.authUser!.id,
          actorMemberId: ctx.member.id,
          actorName: ctx.member.displayName,
          action: 'account.delete',
          entityType: 'account',
          entityId: accountId,
          summary: `删除账户「${existing.name}」`,
        });
      });

      sseHub.broadcast(ledgerId, 'account.changed', { action: 'deleted', accountId }, req.authUser!.id);
      return { ok: true, id: accountId };
    }
  );

  // === CATEGORIES ===
  app.get(
    '/api/ledgers/:id/categories',
    { preHandler: [guards.requireLedgerRole('viewer')] },
    async (req) => {
      const ledgerId = req.ledgerContext!.ledger.id;
      const query = req.query as { type?: string; kind?: string };
      const filterType = query.type ?? query.kind;
      const rows = filterType
        ? (db
            .prepare(
              `SELECT id, ledger_id, name, type, icon, color, parent_id, sort_order, is_system, created_at
               FROM categories WHERE ledger_id = ? AND type = ?
               ORDER BY sort_order ASC, created_at ASC`
            )
            .all(ledgerId, filterType) as any[])
        : (db
            .prepare(
              `SELECT id, ledger_id, name, type, icon, color, parent_id, sort_order, is_system, created_at
               FROM categories WHERE ledger_id = ?
               ORDER BY type ASC, sort_order ASC, created_at ASC`
            )
            .all(ledgerId) as any[]);

      return {
        categories: rows.map((c) => ({
          id: c.id,
          ledgerId: c.ledger_id,
          name: c.name,
          type: c.type,
          icon: c.icon,
          color: c.color,
          parentId: c.parent_id,
          sortOrder: Number(c.sort_order),
          isSystem: Boolean(c.is_system),
          createdAt: c.created_at,
        })),
      };
    }
  );

  app.post(
    '/api/ledgers/:id/categories',
    { preHandler: [guards.requireLedgerRole('admin')] },
    async (req, reply) => {
      const parsed = createCategorySchema.safeParse(req.body);
      if (!parsed.success) {
        throw badRequest(parsed.error.issues[0]?.message ?? '分类参数有误', 'VALIDATION_ERROR');
      }

      const ctx = req.ledgerContext!;
      const ledgerId = ctx.ledger.id;
      const catType = (parsed.data.type ?? parsed.data.kind)!;
      const parentId = parsed.data.parentId ?? null;

      if (parentId) {
        const parentRow = db
          .prepare('SELECT id FROM categories WHERE id = ? AND ledger_id = ?')
          .get(parentId, ledgerId);
        if (!parentRow) {
          throw badRequest('父分类不存在或不属于当前账本');
        }
      }

      const categoryId = newId();
      const ts = nowIso();
      const maxOrderRow = db
        .prepare('SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM categories WHERE ledger_id = ? AND type = ?')
        .get(ledgerId, catType) as { max_order: number };
      const sortOrder = parsed.data.sortOrder ?? Number(maxOrderRow?.max_order ?? -1) + 1;

      withTransaction(db, () => {
        db.prepare(
          `INSERT INTO categories (
            id, ledger_id, name, type, icon, color, parent_id, sort_order, is_system, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
        ).run(
          categoryId,
          ledgerId,
          parsed.data.name,
          catType,
          parsed.data.icon ?? 'tag',
          parsed.data.color ?? '#0F766E',
          parentId,
          sortOrder,
          ts,
          ts
        );

        recordAuditLog(db, {
          ledgerId,
          actorUserId: req.authUser!.id,
          actorMemberId: ctx.member.id,
          actorName: ctx.member.displayName,
          action: 'category.create',
          entityType: 'category',
          entityId: categoryId,
          summary: `新增分类「${parsed.data.name}」`,
          detail: { type: catType },
        });
      });

      const category = {
        id: categoryId,
        ledgerId,
        name: parsed.data.name,
        type: catType,
        icon: parsed.data.icon ?? 'tag',
        color: parsed.data.color ?? '#0F766E',
        parentId,
        sortOrder,
        isSystem: false,
        createdAt: ts,
      };
      sseHub.broadcast(ledgerId, 'category.changed', { action: 'created', category }, req.authUser!.id);
      return reply.status(201).send({ category });
    }
  );

  app.put(
    '/api/ledgers/:id/categories/reorder',
    { preHandler: [guards.requireLedgerRole('admin')] },
    async (req) => {
      const parsed = reorderSchema.safeParse(req.body);
      if (!parsed.success) {
        throw badRequest('请提供有效的分类排序 ID 列表', 'VALIDATION_ERROR');
      }
      const ctx = req.ledgerContext!;
      const ledgerId = ctx.ledger.id;
      const ts = nowIso();

      withTransaction(db, () => {
        const stmt = db.prepare(
          'UPDATE categories SET sort_order = ?, updated_at = ? WHERE id = ? AND ledger_id = ?'
        );
        parsed.data.ids.forEach((catId, index) => {
          stmt.run(index, ts, catId, ledgerId);
        });
      });

      sseHub.broadcast(ledgerId, 'category.changed', { action: 'reordered', ids: parsed.data.ids }, req.authUser!.id);
      return { ok: true };
    }
  );

  app.patch(
    '/api/ledgers/:id/categories/:categoryId',
    { preHandler: [guards.requireLedgerRole('admin')] },
    async (req) => {
      const parsed = updateCategorySchema.safeParse(req.body);
      if (!parsed.success) {
        throw badRequest(parsed.error.issues[0]?.message ?? '更新分类参数有误', 'VALIDATION_ERROR');
      }

      const ctx = req.ledgerContext!;
      const ledgerId = ctx.ledger.id;
      const { categoryId } = req.params as { id: string; categoryId: string };
      const existing = db
        .prepare('SELECT * FROM categories WHERE id = ? AND ledger_id = ?')
        .get(categoryId, ledgerId) as any;
      if (!existing) {
        throw notFound('分类不存在');
      }

      const nextName = parsed.data.name ?? existing.name;
      const nextType = parsed.data.type ?? parsed.data.kind ?? existing.type;
      const nextIcon = parsed.data.icon ?? existing.icon;
      const nextColor = parsed.data.color ?? existing.color;
      const nextParentId = parsed.data.parentId !== undefined ? parsed.data.parentId : existing.parent_id;
      const nextSortOrder = parsed.data.sortOrder ?? Number(existing.sort_order);
      const ts = nowIso();

      if (nextParentId) {
        if (nextParentId === categoryId) {
          throw badRequest('父分类不能是自身');
        }
        const parentRow = db
          .prepare('SELECT id FROM categories WHERE id = ? AND ledger_id = ?')
          .get(nextParentId, ledgerId);
        if (!parentRow) {
          throw badRequest('父分类不存在或不属于当前账本');
        }
      }

      withTransaction(db, () => {
        db.prepare(
          `UPDATE categories
           SET name = ?, type = ?, icon = ?, color = ?, parent_id = ?, sort_order = ?, updated_at = ?
           WHERE id = ? AND ledger_id = ?`
        ).run(nextName, nextType, nextIcon, nextColor, nextParentId, nextSortOrder, ts, categoryId, ledgerId);

        recordAuditLog(db, {
          ledgerId,
          actorUserId: req.authUser!.id,
          actorMemberId: ctx.member.id,
          actorName: ctx.member.displayName,
          action: 'category.update',
          entityType: 'category',
          entityId: categoryId,
          summary: `更新分类「${nextName}」`,
        });
      });

      const category = {
        id: categoryId,
        ledgerId,
        name: nextName,
        type: nextType,
        icon: nextIcon,
        color: nextColor,
        parentId: nextParentId,
        sortOrder: nextSortOrder,
        isSystem: Boolean(existing.is_system),
        createdAt: existing.created_at,
      };
      sseHub.broadcast(ledgerId, 'category.changed', { action: 'updated', category }, req.authUser!.id);
      return { category };
    }
  );

  app.delete(
    '/api/ledgers/:id/categories/:categoryId',
    { preHandler: [guards.requireLedgerRole('admin')] },
    async (req) => {
      const ctx = req.ledgerContext!;
      const ledgerId = ctx.ledger.id;
      const { categoryId } = req.params as { id: string; categoryId: string };
      const existing = db
        .prepare('SELECT id, name FROM categories WHERE id = ? AND ledger_id = ?')
        .get(categoryId, ledgerId) as { id: string; name: string } | undefined;
      if (!existing) {
        throw notFound('分类不存在');
      }

      withTransaction(db, () => {
        db.prepare('DELETE FROM categories WHERE id = ? AND ledger_id = ?').run(categoryId, ledgerId);
        recordAuditLog(db, {
          ledgerId,
          actorUserId: req.authUser!.id,
          actorMemberId: ctx.member.id,
          actorName: ctx.member.displayName,
          action: 'category.delete',
          entityType: 'category',
          entityId: categoryId,
          summary: `删除分类「${existing.name}」`,
        });
      });

      sseHub.broadcast(ledgerId, 'category.changed', { action: 'deleted', categoryId }, req.authUser!.id);
      return { ok: true, id: categoryId };
    }
  );

  // === TAGS ===
  app.get(
    '/api/ledgers/:id/tags',
    { preHandler: [guards.requireLedgerRole('viewer')] },
    async (req) => {
      const ledgerId = req.ledgerContext!.ledger.id;
      const rows = db
        .prepare('SELECT id, ledger_id, name, color, created_at FROM tags WHERE ledger_id = ? ORDER BY created_at ASC')
        .all(ledgerId) as any[];
      return {
        tags: rows.map((t) => ({
          id: t.id,
          ledgerId: t.ledger_id,
          name: t.name,
          color: t.color,
          createdAt: t.created_at,
        })),
      };
    }
  );

  app.post(
    '/api/ledgers/:id/tags',
    { preHandler: [guards.requireLedgerRole('editor')] },
    async (req, reply) => {
      const parsed = createTagSchema.safeParse(req.body);
      if (!parsed.success) {
        throw badRequest(parsed.error.issues[0]?.message ?? '标签参数有误', 'VALIDATION_ERROR');
      }

      const ctx = req.ledgerContext!;
      const ledgerId = ctx.ledger.id;
      const dup = db
        .prepare('SELECT id FROM tags WHERE ledger_id = ? AND name = ?')
        .get(ledgerId, parsed.data.name);
      if (dup) {
        throw conflict(`标签「${parsed.data.name}」已存在`, 'TAG_DUPLICATE');
      }

      const tagId = newId();
      const ts = nowIso();
      const color = parsed.data.color ?? '#0F766E';

      withTransaction(db, () => {
        db.prepare('INSERT INTO tags (id, ledger_id, name, color, created_at) VALUES (?, ?, ?, ?, ?)').run(
          tagId,
          ledgerId,
          parsed.data.name,
          color,
          ts
        );
        recordAuditLog(db, {
          ledgerId,
          actorUserId: req.authUser!.id,
          actorMemberId: ctx.member.id,
          actorName: ctx.member.displayName,
          action: 'tag.create',
          entityType: 'tag',
          entityId: tagId,
          summary: `新增标签「${parsed.data.name}」`,
        });
      });

      const tag = { id: tagId, ledgerId, name: parsed.data.name, color, createdAt: ts };
      sseHub.broadcast(ledgerId, 'tag.changed', { action: 'created', tag }, req.authUser!.id);
      return reply.status(201).send({ tag });
    }
  );

  app.patch(
    '/api/ledgers/:id/tags/:tagId',
    { preHandler: [guards.requireLedgerRole('editor')] },
    async (req) => {
      const parsed = updateTagSchema.safeParse(req.body);
      if (!parsed.success) {
        throw badRequest(parsed.error.issues[0]?.message ?? '更新标签参数有误', 'VALIDATION_ERROR');
      }

      const ctx = req.ledgerContext!;
      const ledgerId = ctx.ledger.id;
      const { tagId } = req.params as { id: string; tagId: string };
      const existing = db
        .prepare('SELECT id, name, color, created_at FROM tags WHERE id = ? AND ledger_id = ?')
        .get(tagId, ledgerId) as { id: string; name: string; color: string; created_at: string } | undefined;
      if (!existing) {
        throw notFound('标签不存在');
      }

      const nextName = parsed.data.name ?? existing.name;
      const nextColor = parsed.data.color ?? existing.color;

      if (nextName !== existing.name) {
        const dup = db
          .prepare('SELECT id FROM tags WHERE ledger_id = ? AND name = ? AND id != ?')
          .get(ledgerId, nextName, tagId);
        if (dup) {
          throw conflict(`标签「${nextName}」已存在`, 'TAG_DUPLICATE');
        }
      }

      withTransaction(db, () => {
        db.prepare('UPDATE tags SET name = ?, color = ? WHERE id = ? AND ledger_id = ?').run(
          nextName,
          nextColor,
          tagId,
          ledgerId
        );
        recordAuditLog(db, {
          ledgerId,
          actorUserId: req.authUser!.id,
          actorMemberId: ctx.member.id,
          actorName: ctx.member.displayName,
          action: 'tag.update',
          entityType: 'tag',
          entityId: tagId,
          summary: `更新标签「${nextName}」`,
        });
      });

      const tag = { id: tagId, ledgerId, name: nextName, color: nextColor, createdAt: existing.created_at };
      sseHub.broadcast(ledgerId, 'tag.changed', { action: 'updated', tag }, req.authUser!.id);
      return { tag };
    }
  );

  app.delete(
    '/api/ledgers/:id/tags/:tagId',
    { preHandler: [guards.requireLedgerRole('editor')] },
    async (req) => {
      const ctx = req.ledgerContext!;
      const ledgerId = ctx.ledger.id;
      const { tagId } = req.params as { id: string; tagId: string };
      const existing = db
        .prepare('SELECT id, name FROM tags WHERE id = ? AND ledger_id = ?')
        .get(tagId, ledgerId) as { id: string; name: string } | undefined;
      if (!existing) {
        throw notFound('标签不存在');
      }

      withTransaction(db, () => {
        db.prepare('DELETE FROM tags WHERE id = ? AND ledger_id = ?').run(tagId, ledgerId);
        recordAuditLog(db, {
          ledgerId,
          actorUserId: req.authUser!.id,
          actorMemberId: ctx.member.id,
          actorName: ctx.member.displayName,
          action: 'tag.delete',
          entityType: 'tag',
          entityId: tagId,
          summary: `删除标签「${existing.name}」`,
        });
      });

      sseHub.broadcast(ledgerId, 'tag.changed', { action: 'deleted', tagId }, req.authUser!.id);
      return { ok: true, id: tagId };
    }
  );
}
