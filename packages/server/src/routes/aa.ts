import type { DatabaseSync } from 'node:sqlite';
import type { FastifyInstance } from 'fastify';
import {
  BookIsleMathError,
  assertPositiveCents,
  formatCents,
  type MemberRole,
  type Settlement,
} from '@bookisle/core';
import { z } from 'zod';
import { withTransaction } from '../db/database.js';
import { badRequest, notFound } from '../errors.js';
import {
  computeLedgerAASummary,
  computeLedgerMemberTrace,
  listLedgerSettlements,
} from '../services/aaEngine.js';
import { recordAuditLog } from '../services/audit.js';
import { getLedgerMemberById } from '../services/ledgerService.js';
import type { SSEHub } from '../services/sseHub.js';
import { newId } from '../utils/crypto.js';
import { normalizeOccurredAt, nowIso } from '../utils/dates.js';

const createSettlementSchema = z.object({
  fromMemberId: z.string().min(1, '请选择付款成员'),
  toMemberId: z.string().min(1, '请选择收款成员'),
  amountCents: z.number().int().positive('结算金额必须为大于 0 的整数分'),
  settledAt: z.string().optional(),
  note: z.string().max(300).optional(),
});

export function registerAARoutes(
  app: FastifyInstance,
  db: DatabaseSync,
  sseHub: SSEHub,
  guards: {
    requireLedgerRole: (role?: MemberRole) => (req: any, reply: any) => Promise<void>;
  }
): void {
  // AA Summary: zero-sum check, balances, simplified debts, pairwise debts, stats
  app.get(
    '/api/ledgers/:id/aa/summary',
    { preHandler: [guards.requireLedgerRole('viewer')] },
    async (req) => {
      return computeLedgerAASummary(db, req.ledgerContext!.ledger.id);
    }
  );

  // Member balance audit trace (账目溯源 / 余额明细)
  app.get(
    '/api/ledgers/:id/aa/trace/:memberId',
    { preHandler: [guards.requireLedgerRole('viewer')] },
    async (req) => {
      const { memberId } = req.params as { id: string; memberId: string };
      return computeLedgerMemberTrace(db, req.ledgerContext!.ledger.id, memberId);
    }
  );

  // List settlements
  app.get(
    '/api/ledgers/:id/settlements',
    { preHandler: [guards.requireLedgerRole('viewer')] },
    async (req) => {
      const settlements = listLedgerSettlements(db, req.ledgerContext!.ledger.id);
      return { settlements };
    }
  );

  // Create settlement (supports one-click full settlement and partial settlement)
  app.post(
    '/api/ledgers/:id/settlements',
    { preHandler: [guards.requireLedgerRole('editor')] },
    async (req, reply) => {
      const parsed = createSettlementSchema.safeParse(req.body);
      if (!parsed.success) {
        throw badRequest(parsed.error.issues[0]?.message ?? '结算参数有误', 'VALIDATION_ERROR');
      }

      try {
        assertPositiveCents(parsed.data.amountCents, 'amountCents');
      } catch (err) {
        if (err instanceof BookIsleMathError) {
          throw badRequest(err.message, err.code);
        }
        throw err;
      }

      if (parsed.data.fromMemberId === parsed.data.toMemberId) {
        throw badRequest('付款成员与收款成员不能为同一人', 'SELF_SETTLEMENT');
      }

      const ctx = req.ledgerContext!;
      const ledgerId = ctx.ledger.id;

      const fromMember = getLedgerMemberById(db, ledgerId, parsed.data.fromMemberId);
      const toMember = getLedgerMemberById(db, ledgerId, parsed.data.toMemberId);
      if (!fromMember || !toMember) {
        throw badRequest('结算双方必须是当前账本的有效成员', 'INVALID_MEMBER');
      }

      const settlementId = newId();
      const settledAt = normalizeOccurredAt(parsed.data.settledAt);
      const note = (parsed.data.note ?? '').trim();
      const ts = nowIso();

      withTransaction(db, () => {
        db.prepare(
          `INSERT INTO settlements (
            id, ledger_id, from_member_id, to_member_id, amount_cents, settled_at, note, created_by_user_id, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          settlementId,
          ledgerId,
          fromMember.id,
          toMember.id,
          parsed.data.amountCents,
          settledAt,
          note,
          req.authUser!.id,
          ts
        );

        recordAuditLog(db, {
          ledgerId,
          actorUserId: req.authUser!.id,
          actorMemberId: ctx.member.id,
          actorName: ctx.member.displayName,
          action: 'settlement.create',
          entityType: 'settlement',
          entityId: settlementId,
          summary: `${fromMember.displayName} 向 ${toMember.displayName} 结算 ${formatCents(parsed.data.amountCents)}`,
          detail: {
            fromMemberId: fromMember.id,
            toMemberId: toMember.id,
            amountCents: parsed.data.amountCents,
            note,
          },
        });
      });

      const settlement: Settlement = {
        id: settlementId,
        ledgerId,
        fromMemberId: fromMember.id,
        toMemberId: toMember.id,
        amountCents: parsed.data.amountCents,
        settledAt,
        note,
        createdBy: req.authUser!.id,
        createdAt: ts,
      };

      sseHub.broadcast(ledgerId, 'settlement.created', { settlement }, req.authUser!.id);
      return reply.status(201).send({ settlement });
    }
  );

  // Void / delete settlement
  app.delete(
    '/api/ledgers/:id/settlements/:settlementId',
    { preHandler: [guards.requireLedgerRole('editor')] },
    async (req) => {
      const ctx = req.ledgerContext!;
      const ledgerId = ctx.ledger.id;
      const { settlementId } = req.params as { id: string; settlementId: string };

      const existing = db
        .prepare('SELECT * FROM settlements WHERE id = ? AND ledger_id = ?')
        .get(settlementId, ledgerId) as any;

      if (!existing) {
        throw notFound('结算记录不存在');
      }

      withTransaction(db, () => {
        db.prepare('DELETE FROM settlements WHERE id = ? AND ledger_id = ?').run(settlementId, ledgerId);
        recordAuditLog(db, {
          ledgerId,
          actorUserId: req.authUser!.id,
          actorMemberId: ctx.member.id,
          actorName: ctx.member.displayName,
          action: 'settlement.delete',
          entityType: 'settlement',
          entityId: settlementId,
          summary: `撤销结算记录 ${formatCents(Number(existing.amount_cents))}`,
          detail: {
            fromMemberId: existing.from_member_id,
            toMemberId: existing.to_member_id,
            amountCents: Number(existing.amount_cents),
          },
        });
      });

      sseHub.broadcast(ledgerId, 'settlement.deleted', { settlementId }, req.authUser!.id);
      return { ok: true, id: settlementId };
    }
  );
}
