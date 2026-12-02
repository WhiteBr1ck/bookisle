import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { Ledger, LedgerMember, LedgerType, MemberRole } from '@bookisle/core';
import { withTransaction } from '../db/database.js';
import { seedDefaultLedgerData, type SeededLedgerResources } from '../db/seeds.js';
import type { AuthUser } from '../middleware/auth.js';
import { newId, pickAvatarColor } from '../utils/crypto.js';
import { nowIso } from '../utils/dates.js';
import { recordAuditLog } from './audit.js';

export interface LedgerDto extends Ledger {
  myMemberId?: string;
  transactionCount?: number;
}

export interface LedgerMemberDto extends LedgerMember {
  username?: string | null;
  email?: string | null;
  status: string;
}

interface LedgerListRow {
  id: string;
  name: string;
  type: LedgerType;
  currency: string;
  description: string;
  icon: string;
  created_by_user_id: string;
  created_at: string;
  updated_at: string;
  my_role: MemberRole;
  my_member_id: string;
  member_count: number;
  transaction_count: number;
}

interface MemberQueryRow {
  id: string;
  ledger_id: string;
  user_id: string | null;
  username: string | null;
  email: string | null;
  display_name: string;
  role: MemberRole;
  is_virtual: number;
  avatar_color: string;
  status: string;
  joined_at: string;
}

export function createLedgerWithDefaults(
  db: DatabaseSync,
  input: {
    name: string;
    type: LedgerType;
    currency?: string;
    description?: string;
    icon?: string;
    user: AuthUser;
    auditSummary?: string;
  }
): { ledger: LedgerDto; ownerMember: LedgerMemberDto; seeded: SeededLedgerResources } {
  return withTransaction(db, () => {
    const ledgerId = newId();
    const memberId = newId();
    const ts = nowIso();
    const currency = (input.currency ?? 'CNY').trim().toUpperCase() || 'CNY';
    const description = (input.description ?? '').trim();
    const icon = (input.icon ?? defaultIconForType(input.type)).trim() || 'book';

    db.prepare(
      `INSERT INTO ledgers (id, name, type, currency, description, icon, created_by_user_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(ledgerId, input.name.trim(), input.type, currency, description, icon, input.user.id, ts, ts);

    const avatarColor = input.user.avatarColor || pickAvatarColor(input.user.username);
    db.prepare(
      `INSERT INTO ledger_members (
        id, ledger_id, user_id, display_name, role, is_virtual, avatar_color, status, joined_at, updated_at
      ) VALUES (?, ?, ?, ?, 'owner', 0, ?, 'active', ?, ?)`
    ).run(memberId, ledgerId, input.user.id, input.user.displayName, avatarColor, ts, ts);

    const seeded = seedDefaultLedgerData(db, ledgerId);

    recordAuditLog(db, {
      ledgerId,
      actorUserId: input.user.id,
      actorMemberId: memberId,
      actorName: input.user.displayName,
      action: 'ledger.create',
      entityType: 'ledger',
      entityId: ledgerId,
      summary: input.auditSummary ?? `创建账本「${input.name.trim()}」`,
      detail: { type: input.type, currency },
    });

    const ledger: LedgerDto = {
      id: ledgerId,
      name: input.name.trim(),
      type: input.type,
      currency,
      description,
      icon,
      createdBy: input.user.id,
      createdAt: ts,
      updatedAt: ts,
      myRole: 'owner',
      myMemberId: memberId,
      memberCount: 1,
      transactionCount: 0,
    };

    const ownerMember: LedgerMemberDto = {
      id: memberId,
      ledgerId,
      userId: input.user.id,
      username: input.user.username,
      email: input.user.email,
      displayName: input.user.displayName,
      role: 'owner',
      isVirtual: false,
      avatarColor,
      status: 'active',
      joinedAt: ts,
    };

    return { ledger, ownerMember, seeded };
  });
}

export function listUserLedgers(db: DatabaseSync, userId: string): LedgerDto[] {
  const rows = db
    .prepare(
      `SELECT l.id, l.name, l.type, l.currency, l.description, l.icon,
              l.created_by_user_id, l.created_at, l.updated_at,
              m.role AS my_role, m.id AS my_member_id,
              (SELECT COUNT(*) FROM ledger_members lm WHERE lm.ledger_id = l.id AND lm.status = 'active') AS member_count,
              (SELECT COUNT(*) FROM transactions t WHERE t.ledger_id = l.id) AS transaction_count
       FROM ledgers l
       INNER JOIN ledger_members m ON m.ledger_id = l.id AND m.user_id = ? AND m.status = 'active'
       ORDER BY l.created_at ASC`
    )
    .all(userId) as unknown as LedgerListRow[];

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    type: r.type,
    currency: r.currency,
    description: r.description,
    icon: r.icon,
    createdBy: r.created_by_user_id,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    myRole: r.my_role,
    myMemberId: r.my_member_id,
    memberCount: Number(r.member_count),
    transactionCount: Number(r.transaction_count),
  }));
}

export function listLedgerMembers(db: DatabaseSync, ledgerId: string): LedgerMemberDto[] {
  const rows = db
    .prepare(
      `SELECT lm.id, lm.ledger_id, lm.user_id, u.username, u.email,
              lm.display_name, lm.role, lm.is_virtual, lm.avatar_color, lm.status, lm.joined_at
       FROM ledger_members lm
       LEFT JOIN users u ON u.id = lm.user_id
       WHERE lm.ledger_id = ? AND lm.status = 'active'
       ORDER BY
         CASE lm.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'editor' THEN 2 ELSE 3 END,
         lm.joined_at ASC`
    )
    .all(ledgerId) as unknown as MemberQueryRow[];

  return rows.map(mapMemberRow);
}

export function getLedgerMemberById(
  db: DatabaseSync,
  ledgerId: string,
  memberId: string
): LedgerMemberDto | null {
  const row = db
    .prepare(
      `SELECT lm.id, lm.ledger_id, lm.user_id, u.username, u.email,
              lm.display_name, lm.role, lm.is_virtual, lm.avatar_color, lm.status, lm.joined_at
       FROM ledger_members lm
       LEFT JOIN users u ON u.id = lm.user_id
       WHERE lm.ledger_id = ? AND lm.id = ?`
    )
    .get(ledgerId, memberId) as unknown as MemberQueryRow | undefined;

  return row ? mapMemberRow(row) : null;
}

export function deleteLedgerCascade(db: DatabaseSync, ledgerId: string, uploadsDir: string): void {
  withTransaction(db, () => {
    db.prepare('DELETE FROM settlements WHERE ledger_id = ?').run(ledgerId);
    db.prepare('DELETE FROM transaction_split_payers WHERE ledger_id = ?').run(ledgerId);
    db.prepare('DELETE FROM transaction_split_participants WHERE ledger_id = ?').run(ledgerId);
    db.prepare(
      'DELETE FROM transaction_tags WHERE transaction_id IN (SELECT id FROM transactions WHERE ledger_id = ?)'
    ).run(ledgerId);
    db.prepare('DELETE FROM attachments WHERE ledger_id = ?').run(ledgerId);
    db.prepare('DELETE FROM transactions WHERE ledger_id = ?').run(ledgerId);
    db.prepare('DELETE FROM recurring_rules WHERE ledger_id = ?').run(ledgerId);
    db.prepare('DELETE FROM quick_templates WHERE ledger_id = ?').run(ledgerId);
    db.prepare('DELETE FROM ledger_invites WHERE ledger_id = ?').run(ledgerId);
    db.prepare('DELETE FROM audit_logs WHERE ledger_id = ?').run(ledgerId);
    db.prepare('DELETE FROM tags WHERE ledger_id = ?').run(ledgerId);
    db.prepare('DELETE FROM categories WHERE ledger_id = ?').run(ledgerId);
    db.prepare('DELETE FROM accounts WHERE ledger_id = ?').run(ledgerId);
    db.prepare('DELETE FROM ledger_members WHERE ledger_id = ?').run(ledgerId);
    db.prepare('DELETE FROM ledgers WHERE id = ?').run(ledgerId);
  });

  const ledgerUploadsDir = path.join(uploadsDir, ledgerId);
  if (fs.existsSync(ledgerUploadsDir)) {
    fs.rmSync(ledgerUploadsDir, { recursive: true, force: true });
  }
}

function mapMemberRow(row: MemberQueryRow): LedgerMemberDto {
  return {
    id: row.id,
    ledgerId: row.ledger_id,
    userId: row.user_id,
    username: row.username ?? null,
    email: row.email ?? null,
    displayName: row.display_name,
    role: row.role,
    isVirtual: Boolean(row.is_virtual),
    avatarColor: row.avatar_color,
    status: row.status,
    joinedAt: row.joined_at,
  };
}

function defaultIconForType(type: LedgerType): string {
  switch (type) {
    case 'personal':
      return 'wallet';
    case 'family':
      return 'home';
    case 'couple':
      return 'heart';
    case 'travel':
      return 'compass';
    case 'team':
      return 'users';
    default:
      return 'book';
  }
}
