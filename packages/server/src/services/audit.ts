import type { DatabaseSync } from 'node:sqlite';
import type { AuditLog } from '@bookisle/core';
import { newId } from '../utils/crypto.js';
import { nowIso } from '../utils/dates.js';

export interface AuditLogInput {
  ledgerId: string;
  actorUserId: string | null;
  actorMemberId: string | null;
  actorName: string;
  action: string;
  entityType: string;
  entityId: string | null;
  summary: string;
  detail?: Record<string, unknown>;
}

export interface AuditLogDto extends AuditLog {
  actorMemberId: string | null;
  detail: Record<string, unknown>;
}

interface AuditLogRow {
  id: string;
  ledger_id: string;
  actor_user_id: string | null;
  actor_member_id: string | null;
  actor_name: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  summary: string;
  detail_json: string;
  created_at: string;
}

export function recordAuditLog(db: DatabaseSync, input: AuditLogInput): AuditLogDto {
  const id = newId();
  const createdAt = nowIso();
  const detail = input.detail ?? {};
  const detailJson = JSON.stringify(detail);

  db.prepare(
    `INSERT INTO audit_logs (
      id, ledger_id, actor_user_id, actor_member_id, actor_name,
      action, entity_type, entity_id, summary, detail_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.ledgerId,
    input.actorUserId,
    input.actorMemberId,
    input.actorName,
    input.action,
    input.entityType,
    input.entityId,
    input.summary,
    detailJson,
    createdAt
  );

  return {
    id,
    ledgerId: input.ledgerId,
    actorUserId: input.actorUserId,
    actorMemberId: input.actorMemberId,
    actorName: input.actorName,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    summary: input.summary,
    detailJson,
    detail,
    createdAt,
  };
}

export function listAuditLogs(
  db: DatabaseSync,
  ledgerId: string,
  options: { limit?: number; offset?: number; entityType?: string; action?: string } = {}
): { items: AuditLogDto[]; total: number } {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  const offset = Math.max(options.offset ?? 0, 0);

  const conditions: string[] = ['ledger_id = ?'];
  const params: Array<string | number> = [ledgerId];

  if (options.entityType) {
    conditions.push('entity_type = ?');
    params.push(options.entityType);
  }
  if (options.action) {
    conditions.push('action = ?');
    params.push(options.action);
  }

  const whereClause = conditions.join(' AND ');
  const countRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM audit_logs WHERE ${whereClause}`)
    .get(...params) as { cnt: number };

  const rows = db
    .prepare(
      `SELECT id, ledger_id, actor_user_id, actor_member_id, actor_name,
              action, entity_type, entity_id, summary, detail_json, created_at
       FROM audit_logs
       WHERE ${whereClause}
       ORDER BY created_at DESC, rowid DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset) as unknown as AuditLogRow[];

  const items: AuditLogDto[] = rows.map((row) => {
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(row.detail_json || '{}');
    } catch {
      parsed = {};
    }
    return {
      id: row.id,
      ledgerId: row.ledger_id,
      actorUserId: row.actor_user_id,
      actorMemberId: row.actor_member_id,
      actorName: row.actor_name,
      action: row.action,
      entityType: row.entity_type,
      entityId: row.entity_id,
      summary: row.summary,
      detailJson: row.detail_json,
      detail: parsed,
      createdAt: row.created_at,
    };
  });

  return { items, total: Number(countRow?.cnt ?? 0) };
}
