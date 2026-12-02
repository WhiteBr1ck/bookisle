import type { DatabaseSync } from 'node:sqlite';
import type { RecurringFrequency, RecurringRule, SplitMode, SplitPayer, TransactionType } from '@bookisle/core';
import { withTransaction } from '../db/database.js';
import { advanceRecurringDate, nowIso, todayDateStr } from '../utils/dates.js';
import { recordAuditLog } from './audit.js';
import type { SSEHub } from './sseHub.js';
import {
  createTransaction,
  type ActorInfo,
  type SplitParticipantPayload,
  type TransactionDto,
} from './transactionService.js';

interface RecurringRuleRow {
  id: string;
  ledger_id: string;
  name: string;
  type: TransactionType;
  amount_cents: number;
  category_id: string | null;
  account_id: string | null;
  to_account_id: string | null;
  frequency: RecurringFrequency;
  interval_count: number;
  day_of_month: number | null;
  day_of_week: number | null;
  next_run_date: string;
  end_date: string | null;
  is_active: number;
  note: string;
  tag_ids_json: string;
  is_split: number;
  split_config_json: string | null;
  last_run_at: string | null;
  created_by_user_id: string;
  created_at: string;
  updated_at: string;
}

interface StoredSplitConfig {
  splitMode?: SplitMode;
  payers?: SplitPayer[];
  participants?: SplitParticipantPayload[];
}

export function mapRecurringRow(row: RecurringRuleRow): RecurringRule {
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
    amountCents: Number(row.amount_cents),
    categoryId: row.category_id,
    accountId: row.account_id,
    toAccountId: row.to_account_id,
    frequency: row.frequency,
    interval: Number(row.interval_count),
    dayOfMonth: row.day_of_month,
    dayOfWeek: row.day_of_week,
    nextRunDate: row.next_run_date,
    endDate: row.end_date,
    isActive: Boolean(row.is_active),
    note: row.note,
    tagIds,
    isSplit: Boolean(row.is_split),
    splitConfigJson: row.split_config_json,
    lastRunAt: row.last_run_at,
    createdBy: row.created_by_user_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function runDueRecurringRulesForLedger(
  db: DatabaseSync,
  ledgerId: string,
  sseHub: SSEHub | null,
  options: { upToDate?: string; actor?: ActorInfo; maxOccurrencesPerRule?: number } = {}
): { generatedCount: number; transactions: TransactionDto[]; updatedRules: RecurringRule[] } {
  const upToDate = options.upToDate ?? todayDateStr();
  const maxOccurrences = options.maxOccurrencesPerRule ?? 36;

  const ledgerRow = db
    .prepare('SELECT currency FROM ledgers WHERE id = ?')
    .get(ledgerId) as { currency: string } | undefined;
  if (!ledgerRow) {
    return { generatedCount: 0, transactions: [], updatedRules: [] };
  }

  const dueRules = db
    .prepare(
      `SELECT * FROM recurring_rules
       WHERE ledger_id = ? AND is_active = 1 AND next_run_date <= ?
       ORDER BY next_run_date ASC`
    )
    .all(ledgerId, upToDate) as unknown as RecurringRuleRow[];

  if (dueRules.length === 0) {
    return { generatedCount: 0, transactions: [], updatedRules: [] };
  }

  const generated: TransactionDto[] = [];
  const updatedRuleIds = new Set<string>();

  withTransaction(db, () => {
    const existingTagRows = db
      .prepare('SELECT id FROM tags WHERE ledger_id = ?')
      .all(ledgerId) as Array<{ id: string }>;
    const existingTagSet = new Set(existingTagRows.map((r) => r.id));

    for (const rule of dueRules) {
      let currentRunDate = rule.next_run_date;
      let isActive = Boolean(rule.is_active);
      let steps = 0;

      let rawTagIds: string[] = [];
      try {
        rawTagIds = JSON.parse(rule.tag_ids_json || '[]');
      } catch {
        rawTagIds = [];
      }
      // Filter out any tags that were deleted after the recurring rule was created
      const tagIds = rawTagIds.filter((id) => existingTagSet.has(id));

      let splitConfig: StoredSplitConfig | null = null;
      if (rule.is_split && rule.split_config_json) {
        try {
          splitConfig = JSON.parse(rule.split_config_json) as StoredSplitConfig;
        } catch {
          splitConfig = null;
        }
      }

      const actor: ActorInfo = options.actor ?? {
        userId: rule.created_by_user_id,
        memberId: null,
        displayName: '周期账单调度',
      };

      while (isActive && currentRunDate <= upToDate && steps < maxOccurrences) {
        if (rule.end_date && currentRunDate > rule.end_date) {
          isActive = false;
          break;
        }

        const existingOccurrence = db
          .prepare(
            `SELECT id FROM transactions
             WHERE recurring_rule_id = ? AND recurring_occurrence_date = ?`
          )
          .get(rule.id, currentRunDate) as { id: string } | undefined;

        if (!existingOccurrence) {
          const tx = createTransaction(
            db,
            ledgerId,
            ledgerRow.currency,
            actor,
            {
              type: rule.type,
              amountCents: Number(rule.amount_cents),
              occurredAt: `${currentRunDate}T09:00:00.000Z`,
              note: rule.note || rule.name,
              categoryId: rule.category_id,
              accountId: rule.account_id,
              fromAccountId: rule.type === 'transfer' ? rule.account_id : null,
              toAccountId: rule.to_account_id,
              tagIds,
              isSplit: Boolean(rule.is_split && splitConfig),
              splitMode: splitConfig?.splitMode ?? null,
              payers: splitConfig?.payers,
              participants: splitConfig?.participants,
              recurringRuleId: rule.id,
              recurringOccurrenceDate: currentRunDate,
            },
            { skipAudit: true }
          );
          generated.push(tx);
        }

        currentRunDate = advanceRecurringDate(currentRunDate, rule.frequency, Number(rule.interval_count));
        if (rule.end_date && currentRunDate > rule.end_date) {
          isActive = false;
        }
        steps += 1;
      }

      const ts = nowIso();
      db.prepare(
        `UPDATE recurring_rules
         SET next_run_date = ?, is_active = ?, last_run_at = ?, updated_at = ?
         WHERE id = ? AND ledger_id = ?`
      ).run(currentRunDate, isActive ? 1 : 0, ts, ts, rule.id, ledgerId);
      updatedRuleIds.add(rule.id);
    }

    if (generated.length > 0) {
      const actor = options.actor;
      recordAuditLog(db, {
        ledgerId,
        actorUserId: actor?.userId ?? null,
        actorMemberId: actor?.memberId ?? null,
        actorName: actor?.displayName ?? '周期账单调度',
        action: 'recurring.run_due',
        entityType: 'recurring',
        entityId: null,
        summary: `执行到期周期账单，生成 ${generated.length} 笔记录`,
        detail: {
          generatedTransactionIds: generated.map((t) => t.id),
          upToDate,
        },
      });
    }
  });

  if (sseHub && generated.length > 0) {
    for (const tx of generated) {
      sseHub.broadcast(ledgerId, 'transaction.created', { transaction: tx }, options.actor?.userId ?? null);
    }
    sseHub.broadcast(ledgerId, 'recurring.changed', { generatedCount: generated.length }, options.actor?.userId ?? null);
  }

  const updatedRows =
    updatedRuleIds.size > 0
      ? (db
          .prepare(
            `SELECT * FROM recurring_rules WHERE ledger_id = ? AND id IN (${Array.from(updatedRuleIds)
              .map(() => '?')
              .join(', ')})`
          )
          .all(ledgerId, ...Array.from(updatedRuleIds)) as unknown as RecurringRuleRow[])
      : [];

  return {
    generatedCount: generated.length,
    transactions: generated,
    updatedRules: updatedRows.map(mapRecurringRow),
  };
}

export function runAllDueRecurringRules(db: DatabaseSync, sseHub: SSEHub | null): number {
  const today = todayDateStr();
  const ledgerRows = db
    .prepare(
      `SELECT DISTINCT ledger_id FROM recurring_rules
       WHERE is_active = 1 AND next_run_date <= ?`
    )
    .all(today) as Array<{ ledger_id: string }>;

  let total = 0;
  for (const row of ledgerRows) {
    try {
      const res = runDueRecurringRulesForLedger(db, row.ledger_id, sseHub, { upToDate: today });
      total += res.generatedCount;
    } catch {
      // Keep scheduler resilient against single malformed ledger rule
    }
  }
  return total;
}
