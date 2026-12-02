import type { DatabaseSync } from 'node:sqlite';
import type { FastifyInstance } from 'fastify';
import type { LedgerInvite, LedgerType, MemberRole } from '@bookisle/core';
import { z } from 'zod';
import type { ServerConfig } from '../config.js';
import { withTransaction } from '../db/database.js';
import { badRequest, conflict, forbidden, notFound } from '../errors.js';
import { ROLE_RANK } from '../middleware/auth.js';
import { listAuditLogs, recordAuditLog } from '../services/audit.js';
import { createDemoLedger } from '../services/demoSeed.js';
import {
  createLedgerWithDefaults,
  deleteLedgerCascade,
  getLedgerMemberById,
  listLedgerMembers,
  listUserLedgers,
} from '../services/ledgerService.js';
import type { SSEHub } from '../services/sseHub.js';
import { computeAccountBalancesMap } from '../services/transactionService.js';
import { generateInviteCode, newId, pickAvatarColor } from '../utils/crypto.js';
import { nowIso } from '../utils/dates.js';

const ledgerTypeSchema = z.enum(['personal', 'family', 'couple', 'travel', 'team', 'custom']);
const memberRoleSchema = z.enum(['owner', 'admin', 'editor', 'viewer']);
const inviteRoleSchema = z.enum(['admin', 'editor', 'viewer']);

const createLedgerSchema = z.object({
  name: z.string().trim().min(1, '账本名称不能为空').max(60),
  type: ledgerTypeSchema.default('personal'),
  currency: z.string().trim().min(3).max(8).optional(),
  description: z.string().trim().max(300).optional(),
  icon: z.string().trim().max(40).optional(),
});

const updateLedgerSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  type: ledgerTypeSchema.optional(),
  currency: z.string().trim().min(3).max(8).optional(),
  description: z.string().trim().max(300).optional(),
  icon: z.string().trim().max(40).optional(),
});

const createMemberSchema = z
  .object({
    displayName: z.string().trim().min(1).max(40).optional(),
    name: z.string().trim().min(1).max(40).optional(),
    role: inviteRoleSchema.default('editor'),
    avatarColor: z.string().trim().max(24).optional(),
  })
  .refine((d) => Boolean(d.displayName || d.name), { message: '成员名称不能为空' });

const updateMemberSchema = z.object({
  displayName: z.string().trim().min(1).max(40).optional(),
  name: z.string().trim().min(1).max(40).optional(),
  role: memberRoleSchema.optional(),
  avatarColor: z.string().trim().max(24).optional(),
});

const createInviteSchema = z.object({
  role: inviteRoleSchema.default('editor'),
  maxUses: z.number().int().min(1).max(1000).nullable().optional(),
  expiresInHours: z.number().int().min(1).max(24 * 365).optional(),
  expiresAt: z.string().nullable().optional(),
  targetVirtualMemberId: z.string().trim().min(1).nullable().optional(),
});

interface InviteRow {
  id: string;
  ledger_id: string;
  code: string;
  role: MemberRole;
  target_virtual_member_id: string | null;
  max_uses: number | null;
  used_count: number;
  expires_at: string | null;
  revoked: number;
  created_by_user_id: string;
  created_at: string;
}

function mapInviteRow(row: InviteRow): LedgerInvite {
  return {
    id: row.id,
    ledgerId: row.ledger_id,
    code: row.code,
    role: row.role,
    targetVirtualMemberId: row.target_virtual_member_id,
    maxUses: row.max_uses === null ? null : Number(row.max_uses),
    usedCount: Number(row.used_count),
    expiresAt: row.expires_at,
    createdBy: row.created_by_user_id,
    createdAt: row.created_at,
  };
}

export function registerLedgerRoutes(
  app: FastifyInstance,
  db: DatabaseSync,
  config: ServerConfig,
  sseHub: SSEHub,
  guards: {
    requireAuth: (req: any, reply: any) => Promise<void>;
    requireLedgerRole: (role?: MemberRole) => (req: any, reply: any) => Promise<void>;
  }
): void {
  // List user's ledgers
  app.get('/api/ledgers', { preHandler: [guards.requireAuth] }, async (req) => {
    const ledgers = listUserLedgers(db, req.authUser!.id);
    return { ledgers };
  });

  // Create new ledger
  app.post('/api/ledgers', { preHandler: [guards.requireAuth] }, async (req, reply) => {
    const parsed = createLedgerSchema.safeParse(req.body);
    if (!parsed.success) {
      throw badRequest(parsed.error.issues[0]?.message ?? '账本参数有误', 'VALIDATION_ERROR');
    }
    const { ledger, ownerMember } = createLedgerWithDefaults(db, {
      name: parsed.data.name,
      type: parsed.data.type as LedgerType,
      currency: parsed.data.currency,
      description: parsed.data.description,
      icon: parsed.data.icon,
      user: req.authUser!,
    });
    return reply.status(201).send({ ledger, member: ownerMember });
  });

  // Create demo ledger ("云南五日游 AA账本")
  app.post('/api/ledgers/demo', { preHandler: [guards.requireAuth] }, async (req, reply) => {
    const result = createDemoLedger(db, req.authUser!);
    return reply.status(201).send(result);
  });

  // Get single ledger details + metadata
  app.get(
    '/api/ledgers/:id',
    { preHandler: [guards.requireLedgerRole('viewer')] },
    async (req) => {
      const ctx = req.ledgerContext!;
      const ledgerId = ctx.ledger.id;
      const members = listLedgerMembers(db, ledgerId);
      const balances = computeAccountBalancesMap(db, ledgerId);

      const accountRows = db
        .prepare(
          `SELECT id, ledger_id, name, type, initial_balance_cents, icon, color, sort_order, is_archived, created_at
           FROM accounts WHERE ledger_id = ? ORDER BY sort_order ASC, created_at ASC`
        )
        .all(ledgerId) as any[];

      const accounts = accountRows.map((a) => ({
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
      }));

      const categoryRows = db
        .prepare(
          `SELECT id, ledger_id, name, type, icon, color, parent_id, sort_order, is_system, created_at
           FROM categories WHERE ledger_id = ? ORDER BY type ASC, sort_order ASC, created_at ASC`
        )
        .all(ledgerId) as any[];

      const categories = categoryRows.map((c) => ({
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
      }));

      const tagRows = db
        .prepare('SELECT id, ledger_id, name, color, created_at FROM tags WHERE ledger_id = ? ORDER BY created_at ASC')
        .all(ledgerId) as any[];

      const tags = tagRows.map((t) => ({
        id: t.id,
        ledgerId: t.ledger_id,
        name: t.name,
        color: t.color,
        createdAt: t.created_at,
      }));

      const txCountRow = db
        .prepare('SELECT COUNT(*) AS cnt FROM transactions WHERE ledger_id = ?')
        .get(ledgerId) as { cnt: number };

      return {
        ledger: {
          id: ctx.ledger.id,
          name: ctx.ledger.name,
          type: ctx.ledger.type,
          currency: ctx.ledger.currency,
          description: ctx.ledger.description,
          icon: ctx.ledger.icon,
          createdBy: ctx.ledger.createdByUserId,
          createdAt: ctx.ledger.createdAt,
          updatedAt: ctx.ledger.updatedAt,
          myRole: ctx.member.role,
          myMemberId: ctx.member.id,
          memberCount: members.length,
          transactionCount: Number(txCountRow?.cnt ?? 0),
        },
        member: ctx.member,
        members,
        accounts,
        categories,
        tags,
      };
    }
  );

  // Update ledger settings (admin/owner)
  app.patch(
    '/api/ledgers/:id',
    { preHandler: [guards.requireLedgerRole('admin')] },
    async (req) => {
      const parsed = updateLedgerSchema.safeParse(req.body);
      if (!parsed.success) {
        throw badRequest(parsed.error.issues[0]?.message ?? '更新参数有误', 'VALIDATION_ERROR');
      }

      const ctx = req.ledgerContext!;
      const ledgerId = ctx.ledger.id;
      const nextName = parsed.data.name ?? ctx.ledger.name;
      const nextType = parsed.data.type ?? ctx.ledger.type;
      const nextCurrency = parsed.data.currency ? parsed.data.currency.toUpperCase() : ctx.ledger.currency;
      const nextDescription = parsed.data.description ?? ctx.ledger.description;
      const nextIcon = parsed.data.icon ?? ctx.ledger.icon;
      const ts = nowIso();

      withTransaction(db, () => {
        db.prepare(
          `UPDATE ledgers
           SET name = ?, type = ?, currency = ?, description = ?, icon = ?, updated_at = ?
           WHERE id = ?`
        ).run(nextName, nextType, nextCurrency, nextDescription, nextIcon, ts, ledgerId);

        recordAuditLog(db, {
          ledgerId,
          actorUserId: req.authUser!.id,
          actorMemberId: ctx.member.id,
          actorName: ctx.member.displayName,
          action: 'ledger.update',
          entityType: 'ledger',
          entityId: ledgerId,
          summary: `更新账本设置「${nextName}」`,
          detail: parsed.data as Record<string, unknown>,
        });
      });

      const updatedLedger = {
        id: ledgerId,
        name: nextName,
        type: nextType,
        currency: nextCurrency,
        description: nextDescription,
        icon: nextIcon,
        createdBy: ctx.ledger.createdByUserId,
        createdAt: ctx.ledger.createdAt,
        updatedAt: ts,
        myRole: ctx.member.role,
        myMemberId: ctx.member.id,
      };

      sseHub.broadcast(ledgerId, 'ledger.updated', { ledger: updatedLedger }, req.authUser!.id);
      return { ledger: updatedLedger };
    }
  );

  // Delete ledger (owner only)
  app.delete(
    '/api/ledgers/:id',
    { preHandler: [guards.requireLedgerRole('owner')] },
    async (req) => {
      const ledgerId = req.ledgerContext!.ledger.id;
      deleteLedgerCascade(db, ledgerId, config.uploadsDir);
      return { ok: true, id: ledgerId };
    }
  );

  // List members
  app.get(
    '/api/ledgers/:id/members',
    { preHandler: [guards.requireLedgerRole('viewer')] },
    async (req) => {
      const members = listLedgerMembers(db, req.ledgerContext!.ledger.id);
      return { members };
    }
  );

  // Add virtual/offline member (admin/owner)
  app.post(
    '/api/ledgers/:id/members',
    { preHandler: [guards.requireLedgerRole('admin')] },
    async (req, reply) => {
      const parsed = createMemberSchema.safeParse(req.body);
      if (!parsed.success) {
        throw badRequest(parsed.error.issues[0]?.message ?? '成员信息有误', 'VALIDATION_ERROR');
      }

      const ctx = req.ledgerContext!;
      const ledgerId = ctx.ledger.id;
      const displayName = (parsed.data.displayName ?? parsed.data.name)!.trim();
      const role = parsed.data.role;
      const avatarColor = parsed.data.avatarColor || pickAvatarColor(displayName);
      const memberId = newId();
      const ts = nowIso();

      withTransaction(db, () => {
        db.prepare(
          `INSERT INTO ledger_members (
            id, ledger_id, user_id, display_name, role, is_virtual, avatar_color, status, joined_at, updated_at
          ) VALUES (?, ?, NULL, ?, ?, 1, ?, 'active', ?, ?)`
        ).run(memberId, ledgerId, displayName, role, avatarColor, ts, ts);

        recordAuditLog(db, {
          ledgerId,
          actorUserId: req.authUser!.id,
          actorMemberId: ctx.member.id,
          actorName: ctx.member.displayName,
          action: 'member.create',
          entityType: 'member',
          entityId: memberId,
          summary: `添加离线成员「${displayName}」`,
          detail: { displayName, role, isVirtual: true },
        });
      });

      const member = getLedgerMemberById(db, ledgerId, memberId)!;
      sseHub.broadcast(ledgerId, 'member.added', { member }, req.authUser!.id);
      return reply.status(201).send({ member });
    }
  );

  // Update member (admin/owner)
  app.patch(
    '/api/ledgers/:id/members/:memberId',
    { preHandler: [guards.requireLedgerRole('admin')] },
    async (req) => {
      const parsed = updateMemberSchema.safeParse(req.body);
      if (!parsed.success) {
        throw badRequest(parsed.error.issues[0]?.message ?? '更新参数有误', 'VALIDATION_ERROR');
      }

      const ctx = req.ledgerContext!;
      const ledgerId = ctx.ledger.id;
      const { memberId } = req.params as { id: string; memberId: string };
      const target = getLedgerMemberById(db, ledgerId, memberId);
      if (!target) {
        throw notFound('成员不存在');
      }

      if (parsed.data.role && parsed.data.role !== target.role) {
        if (target.isVirtual && parsed.data.role === 'owner') {
          throw badRequest('离线成员无法设为账本所有者');
        }
        if (ctx.member.role !== 'owner') {
          if (target.role === 'owner' || target.role === 'admin' || parsed.data.role === 'owner' || parsed.data.role === 'admin') {
            throw forbidden('只有账本所有者可以调整管理员或所有者角色');
          }
        }
        if (target.role === 'owner' && parsed.data.role !== 'owner') {
          const ownerCountRow = db
            .prepare("SELECT COUNT(*) AS cnt FROM ledger_members WHERE ledger_id = ? AND role = 'owner' AND status = 'active'")
            .get(ledgerId) as { cnt: number };
          if (Number(ownerCountRow?.cnt ?? 0) <= 1) {
            throw conflict('账本至少保留一位所有者，无法降级最后一位所有者', 'LAST_OWNER_PROTECTED');
          }
        }
      }

      const nextName = (parsed.data.displayName ?? parsed.data.name ?? target.displayName).trim();
      const nextRole = parsed.data.role ?? target.role;
      const nextColor = parsed.data.avatarColor ?? target.avatarColor ?? '#0F766E';
      const ts = nowIso();

      withTransaction(db, () => {
        db.prepare(
          `UPDATE ledger_members
           SET display_name = ?, role = ?, avatar_color = ?, updated_at = ?
           WHERE id = ? AND ledger_id = ?`
        ).run(nextName, nextRole, nextColor, ts, memberId, ledgerId);

        recordAuditLog(db, {
          ledgerId,
          actorUserId: req.authUser!.id,
          actorMemberId: ctx.member.id,
          actorName: ctx.member.displayName,
          action: 'member.update',
          entityType: 'member',
          entityId: memberId,
          summary: `更新成员「${nextName}」权限或信息`,
          detail: { previousRole: target.role, nextRole, nextName },
        });
      });

      const updated = getLedgerMemberById(db, ledgerId, memberId)!;
      sseHub.broadcast(ledgerId, 'member.updated', { member: updated }, req.authUser!.id);
      return { member: updated };
    }
  );

  // Delete member (admin/owner)
  app.delete(
    '/api/ledgers/:id/members/:memberId',
    { preHandler: [guards.requireLedgerRole('admin')] },
    async (req) => {
      const ctx = req.ledgerContext!;
      const ledgerId = ctx.ledger.id;
      const { memberId } = req.params as { id: string; memberId: string };
      const target = getLedgerMemberById(db, ledgerId, memberId);
      if (!target) {
        throw notFound('成员不存在');
      }

      if (ROLE_RANK[target.role] >= ROLE_RANK[ctx.member.role] && ctx.member.role !== 'owner') {
        throw forbidden('无权移除同级或更高级别的成员');
      }

      if (target.role === 'owner') {
        const ownerCountRow = db
          .prepare("SELECT COUNT(*) AS cnt FROM ledger_members WHERE ledger_id = ? AND role = 'owner' AND status = 'active'")
          .get(ledgerId) as { cnt: number };
        if (Number(ownerCountRow?.cnt ?? 0) <= 1) {
          throw conflict('不能移除账本的最后一位所有者', 'LAST_OWNER_PROTECTED');
        }
      }

      const payerRef = db
        .prepare('SELECT 1 FROM transaction_split_payers WHERE ledger_id = ? AND member_id = ? LIMIT 1')
        .get(ledgerId, memberId);
      const partRef = db
        .prepare('SELECT 1 FROM transaction_split_participants WHERE ledger_id = ? AND member_id = ? LIMIT 1')
        .get(ledgerId, memberId);
      const settleRef = db
        .prepare('SELECT 1 FROM settlements WHERE ledger_id = ? AND (from_member_id = ? OR to_member_id = ?) LIMIT 1')
        .get(ledgerId, memberId, memberId);

      if (payerRef || partRef || settleRef) {
        throw conflict('该成员已参与分账或结算记录，无法直接删除', 'MEMBER_IN_USE');
      }

      withTransaction(db, () => {
        db.prepare('DELETE FROM ledger_members WHERE id = ? AND ledger_id = ?').run(memberId, ledgerId);
        recordAuditLog(db, {
          ledgerId,
          actorUserId: req.authUser!.id,
          actorMemberId: ctx.member.id,
          actorName: ctx.member.displayName,
          action: 'member.delete',
          entityType: 'member',
          entityId: memberId,
          summary: `移除成员「${target.displayName}」`,
          detail: { memberId, displayName: target.displayName },
        });
      });

      sseHub.broadcast(ledgerId, 'member.removed', { memberId }, req.authUser!.id);
      return { ok: true, id: memberId };
    }
  );

  // List active invites (admin/owner)
  app.get(
    '/api/ledgers/:id/invites',
    { preHandler: [guards.requireLedgerRole('admin')] },
    async (req) => {
      const ledgerId = req.ledgerContext!.ledger.id;
      const rows = db
        .prepare(
          `SELECT id, ledger_id, code, role, target_virtual_member_id, max_uses, used_count, expires_at, revoked, created_by_user_id, created_at
           FROM ledger_invites
           WHERE ledger_id = ? AND revoked = 0
           ORDER BY created_at DESC`
        )
        .all(ledgerId) as unknown as InviteRow[];
      return { invites: rows.map(mapInviteRow) };
    }
  );

  // Create invite (admin/owner)
  app.post(
    '/api/ledgers/:id/invites',
    { preHandler: [guards.requireLedgerRole('admin')] },
    async (req, reply) => {
      const parsed = createInviteSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw badRequest(parsed.error.issues[0]?.message ?? '邀请参数有误', 'VALIDATION_ERROR');
      }

      const ctx = req.ledgerContext!;
      const ledgerId = ctx.ledger.id;
      const targetVirtualMemberId = parsed.data.targetVirtualMemberId ?? null;

      if (parsed.data.role === 'admin' && ctx.member.role !== 'owner') {
        throw forbidden('只有账本所有者可以生成管理员邀请码');
      }

      if (targetVirtualMemberId) {
        const vm = getLedgerMemberById(db, ledgerId, targetVirtualMemberId);
        if (!vm) {
          throw badRequest('指定的离线成员不存在于当前账本');
        }
        if (!vm.isVirtual || vm.userId !== null) {
          throw badRequest('该成员已关联账号，无法再次绑定邀请码');
        }
      }

      let expiresAt: string | null = parsed.data.expiresAt ?? null;
      if (!expiresAt && parsed.data.expiresInHours) {
        expiresAt = new Date(Date.now() + parsed.data.expiresInHours * 3600 * 1000).toISOString();
      }

      const maxUses = targetVirtualMemberId ? 1 : (parsed.data.maxUses ?? null);
      const inviteId = newId();
      const code = generateInviteCode(8);
      const ts = nowIso();

      withTransaction(db, () => {
        db.prepare(
          `INSERT INTO ledger_invites (
            id, ledger_id, code, role, target_virtual_member_id, max_uses, used_count, expires_at, revoked, created_by_user_id, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, 0, ?, ?)`
        ).run(inviteId, ledgerId, code, parsed.data.role, targetVirtualMemberId, maxUses, expiresAt, req.authUser!.id, ts);

        recordAuditLog(db, {
          ledgerId,
          actorUserId: req.authUser!.id,
          actorMemberId: ctx.member.id,
          actorName: ctx.member.displayName,
          action: 'invite.create',
          entityType: 'invite',
          entityId: inviteId,
          summary: `生成邀请码 ${code} (${parsed.data.role})`,
          detail: { code, role: parsed.data.role, targetVirtualMemberId, maxUses, expiresAt },
        });
      });

      const inviteRow = db
        .prepare('SELECT * FROM ledger_invites WHERE id = ?')
        .get(inviteId) as unknown as InviteRow;

      return reply.status(201).send({ invite: mapInviteRow(inviteRow) });
    }
  );

  // Revoke invite (admin/owner)
  app.delete(
    '/api/ledgers/:id/invites/:inviteId',
    { preHandler: [guards.requireLedgerRole('admin')] },
    async (req) => {
      const ctx = req.ledgerContext!;
      const ledgerId = ctx.ledger.id;
      const { inviteId } = req.params as { id: string; inviteId: string };

      const existing = db
        .prepare('SELECT id, code FROM ledger_invites WHERE id = ? AND ledger_id = ?')
        .get(inviteId, ledgerId) as { id: string; code: string } | undefined;
      if (!existing) {
        throw notFound('邀请码不存在');
      }

      withTransaction(db, () => {
        db.prepare('UPDATE ledger_invites SET revoked = 1 WHERE id = ? AND ledger_id = ?').run(inviteId, ledgerId);
        recordAuditLog(db, {
          ledgerId,
          actorUserId: req.authUser!.id,
          actorMemberId: ctx.member.id,
          actorName: ctx.member.displayName,
          action: 'invite.revoke',
          entityType: 'invite',
          entityId: inviteId,
          summary: `撤销邀请码 ${existing.code}`,
        });
      });

      return { ok: true, id: inviteId };
    }
  );

  // Join ledger via invite code
  app.post('/api/invites/:code/join', { preHandler: [guards.requireAuth] }, async (req) => {
    const { code } = req.params as { code: string };
    const normalizedCode = code.trim().toUpperCase();
    const user = req.authUser!;

    const result = withTransaction(db, () => {
      const invite = db
        .prepare('SELECT * FROM ledger_invites WHERE code = ?')
        .get(normalizedCode) as unknown as InviteRow | undefined;

      if (!invite || invite.revoked) {
        throw notFound('邀请码无效或已被撤销', 'INVALID_INVITE');
      }

      const now = nowIso();
      if (invite.expires_at && invite.expires_at <= now) {
        throw badRequest('邀请码已过期', 'INVITE_EXPIRED');
      }
      if (invite.max_uses !== null && Number(invite.used_count) >= Number(invite.max_uses)) {
        throw badRequest('邀请码已达到使用次数上限', 'INVITE_EXHAUSTED');
      }

      const ledgerRow = db
        .prepare('SELECT * FROM ledgers WHERE id = ?')
        .get(invite.ledger_id) as any;
      if (!ledgerRow) {
        throw notFound('对应账本不存在');
      }

      const existingMember = db
        .prepare("SELECT id FROM ledger_members WHERE ledger_id = ? AND user_id = ? AND status = 'active'")
        .get(invite.ledger_id, user.id) as { id: string } | undefined;

      if (existingMember) {
        const member = getLedgerMemberById(db, invite.ledger_id, existingMember.id)!;
        return {
          alreadyMember: true,
          linkedVirtualMember: false,
          ledgerId: invite.ledger_id,
          ledger: {
            id: ledgerRow.id,
            name: ledgerRow.name,
            type: ledgerRow.type,
            currency: ledgerRow.currency,
            description: ledgerRow.description,
            icon: ledgerRow.icon,
            createdBy: ledgerRow.created_by_user_id,
            createdAt: ledgerRow.created_at,
            updatedAt: ledgerRow.updated_at,
            myRole: member.role,
            myMemberId: member.id,
          },
          member,
        };
      }

      let memberId: string;
      let linkedVirtualMember = false;

      if (invite.target_virtual_member_id) {
        const vm = db
          .prepare('SELECT id, user_id, is_virtual, display_name FROM ledger_members WHERE id = ? AND ledger_id = ?')
          .get(invite.target_virtual_member_id, invite.ledger_id) as
          | { id: string; user_id: string | null; is_virtual: number; display_name: string }
          | undefined;

        if (vm && vm.user_id === null && vm.is_virtual === 1) {
          memberId = vm.id;
          linkedVirtualMember = true;
          db.prepare(
            `UPDATE ledger_members
             SET user_id = ?, is_virtual = 0, role = ?, updated_at = ?
             WHERE id = ? AND ledger_id = ?`
          ).run(user.id, invite.role, now, memberId, invite.ledger_id);
        } else {
          throw conflict('该邀请码绑定的离线成员已被其他账号认领', 'VIRTUAL_MEMBER_ALREADY_LINKED');
        }
      } else {
        memberId = newId();
        db.prepare(
          `INSERT INTO ledger_members (
            id, ledger_id, user_id, display_name, role, is_virtual, avatar_color, status, joined_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, 0, ?, 'active', ?, ?)`
        ).run(
          memberId,
          invite.ledger_id,
          user.id,
          user.displayName,
          invite.role,
          user.avatarColor || pickAvatarColor(user.username),
          now,
          now
        );
      }

      db.prepare('UPDATE ledger_invites SET used_count = used_count + 1 WHERE id = ?').run(invite.id);

      const member = getLedgerMemberById(db, invite.ledger_id, memberId)!;

      recordAuditLog(db, {
        ledgerId: invite.ledger_id,
        actorUserId: user.id,
        actorMemberId: member.id,
        actorName: member.displayName,
        action: 'invite.join',
        entityType: 'member',
        entityId: member.id,
        summary: linkedVirtualMember
          ? `${user.displayName} 通过邀请码认领离线成员「${member.displayName}」`
          : `${user.displayName} 通过邀请码加入账本`,
        detail: { inviteCode: normalizedCode, role: member.role, linkedVirtualMember },
      });

      return {
        alreadyMember: false,
        linkedVirtualMember,
        ledgerId: invite.ledger_id,
        ledger: {
          id: ledgerRow.id,
          name: ledgerRow.name,
          type: ledgerRow.type,
          currency: ledgerRow.currency,
          description: ledgerRow.description,
          icon: ledgerRow.icon,
          createdBy: ledgerRow.created_by_user_id,
          createdAt: ledgerRow.created_at,
          updatedAt: ledgerRow.updated_at,
          myRole: member.role,
          myMemberId: member.id,
        },
        member,
      };
    });

    if (!result.alreadyMember) {
      sseHub.broadcast(
        result.ledgerId,
        result.linkedVirtualMember ? 'member.updated' : 'member.added',
        { member: result.member },
        user.id
      );
    }

    return {
      alreadyMember: result.alreadyMember,
      linkedVirtualMember: result.linkedVirtualMember,
      ledger: result.ledger,
      member: result.member,
    };
  });

  // Audit logs
  app.get(
    '/api/ledgers/:id/audit-logs',
    { preHandler: [guards.requireLedgerRole('viewer')] },
    async (req) => {
      const query = req.query as { limit?: string; offset?: string; entityType?: string; action?: string };
      const limit = query.limit ? Number(query.limit) : 50;
      const offset = query.offset ? Number(query.offset) : 0;
      return listAuditLogs(db, req.ledgerContext!.ledger.id, {
        limit: Number.isFinite(limit) ? limit : 50,
        offset: Number.isFinite(offset) ? offset : 0,
        entityType: query.entityType || undefined,
        action: query.action || undefined,
      });
    }
  );

  // Real-time SSE stream per ledger
  app.get(
    '/api/ledgers/:id/events',
    { preHandler: [guards.requireLedgerRole('viewer')] },
    async (req, reply) => {
      const ledgerId = req.ledgerContext!.ledger.id;
      const userId = req.authUser!.id;

      reply.hijack();
      const rawRes = reply.raw;
      const origin = req.headers.origin;
      const headers: Record<string, string> = {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      };
      if (origin) {
        headers['Access-Control-Allow-Origin'] = origin;
        headers['Access-Control-Allow-Credentials'] = 'true';
      }
      rawRes.writeHead(200, headers);
      sseHub.subscribe(ledgerId, userId, rawRes);
    }
  );
}
