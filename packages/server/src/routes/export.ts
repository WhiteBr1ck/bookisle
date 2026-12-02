import type { DatabaseSync } from 'node:sqlite';
import type { FastifyInstance } from 'fastify';
import {
  centsToDecimalString,
  computeLedgerBalances,
  computePairwiseDebts,
  simplifyDebts,
  type AASummaryResponse,
  type MemberRole,
  type TransactionType,
} from '@bookisle/core';
import { badRequest } from '../errors.js';
import { listLedgerSettlements } from '../services/aaEngine.js';
import {
  ALL_EXPORT_SHEETS,
  buildLedgerExcelBuffer,
  type ExportSheetKey,
} from '../services/excelExport.js';
import { listLedgerMembers } from '../services/ledgerService.js';
import { mapRecurringRow } from '../services/recurringService.js';
import { hydrateTransactionRows, transactionTypeLabel } from '../services/transactionService.js';
import { buildCsv } from '../utils/csv.js';
import { normalizeEndDateFilter, normalizeStartDateFilter, nowIso } from '../utils/dates.js';

const VALID_TX_TYPES = new Set<TransactionType>([
  'expense',
  'income',
  'transfer',
  'refund',
  'reimbursement',
]);

const VALID_SHEETS = new Set<ExportSheetKey>(ALL_EXPORT_SHEETS);

interface ExportQueryParams {
  format?: string;
  startDate?: string;
  endDate?: string;
  types?: string;
  onlySplit?: string;
  isSplit?: string;
  memberId?: string;
  categoryId?: string;
  sheets?: string;
}

function parseTypesFilter(raw?: string): TransactionType[] | null {
  if (!raw || !raw.trim()) return null;
  const parts = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;

  const unique: TransactionType[] = [];
  for (const part of parts) {
    if (!VALID_TX_TYPES.has(part as TransactionType)) {
      throw badRequest(`不支持的账单类型筛选: ${part}`, 'INVALID_TRANSACTION_TYPE');
    }
    if (!unique.includes(part as TransactionType)) {
      unique.push(part as TransactionType);
    }
  }
  return unique;
}

function parseSheetsFilter(raw?: string): ExportSheetKey[] {
  if (raw === undefined || raw.trim() === '') {
    return [...ALL_EXPORT_SHEETS];
  }
  const parts = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) {
    throw badRequest('请至少选择一个导出工作表', 'INVALID_EXPORT_SHEETS');
  }

  const selected: ExportSheetKey[] = [];
  for (const part of parts) {
    if (!VALID_SHEETS.has(part as ExportSheetKey)) {
      throw badRequest(`不支持的工作表选项: ${part}`, 'INVALID_EXPORT_SHEETS');
    }
    if (!selected.includes(part as ExportSheetKey)) {
      selected.push(part as ExportSheetKey);
    }
  }
  return selected;
}

function parseOptionalBool(raw?: string): boolean | null {
  if (raw === undefined || raw === '') return null;
  const norm = raw.trim().toLowerCase();
  if (norm === 'true' || norm === '1') return true;
  if (norm === 'false' || norm === '0') return false;
  throw badRequest(`无效的布尔参数值: ${raw}`, 'VALIDATION_ERROR');
}

function buildXlsxContentDisposition(ledgerName: string, startDate?: string, endDate?: string): string {
  const rangeTag =
    startDate && endDate
      ? `${startDate}_${endDate}`
      : startDate
        ? `${startDate}_至今`
        : endDate
          ? `截至_${endDate}`
          : '全部';
  const rawStem = `${ledgerName}-${rangeTag}`
    .replace(/[/\\:*?"<>|\r\n\u00B7\u30FB]+/g, '_')
    .trim();
  const safeStem = rawStem || 'bookisle-export';
  const encodedUtf8 = encodeURIComponent(`${safeStem}.xlsx`);
  return `attachment; filename="bookisle-export.xlsx"; filename*=UTF-8''${encodedUtf8}`;
}

export function registerExportRoutes(
  app: FastifyInstance,
  db: DatabaseSync,
  guards: {
    requireLedgerRole: (role?: MemberRole) => (req: any, reply: any) => Promise<void>;
  }
): void {
  app.get(
    '/api/ledgers/:id/export',
    { preHandler: [guards.requireLedgerRole('viewer')] },
    async (req, reply) => {
      const ctx = req.ledgerContext!;
      const ledgerId = ctx.ledger.id;
      const query = req.query as ExportQueryParams;
      const format = (query.format ?? 'json').toLowerCase().trim();

      if (format !== 'json' && format !== 'csv' && format !== 'xlsx') {
        throw badRequest('导出格式仅支持 json、csv 或 xlsx', 'INVALID_EXPORT_FORMAT');
      }

      const startIso = query.startDate?.trim() ? normalizeStartDateFilter(query.startDate) : null;
      const endIso = query.endDate?.trim() ? normalizeEndDateFilter(query.endDate) : null;
      const typesFilter = parseTypesFilter(query.types);
      const onlySplit = parseOptionalBool(query.onlySplit ?? query.isSplit);
      const memberIdFilter = query.memberId?.trim() || null;
      const categoryIdFilter = query.categoryId?.trim() || null;
      const sheets = parseSheetsFilter(query.sheets);

      // Build shared transaction filter conditions (scoped strictly to ledgerId)
      const baseConditions: string[] = ['t.ledger_id = ?'];
      const baseParams: Array<string | number> = [ledgerId];

      if (startIso) {
        baseConditions.push('t.occurred_at >= ?');
        baseParams.push(startIso);
      }
      if (endIso) {
        baseConditions.push('t.occurred_at <= ?');
        baseParams.push(endIso);
      }
      if (typesFilter && typesFilter.length > 0) {
        baseConditions.push(`t.type IN (${typesFilter.map(() => '?').join(', ')})`);
        baseParams.push(...typesFilter);
      }
      if (onlySplit === true) {
        baseConditions.push('t.is_split = 1');
      } else if (onlySplit === false) {
        baseConditions.push('t.is_split = 0');
      }
      if (categoryIdFilter) {
        baseConditions.push('t.category_id = ?');
        baseParams.push(categoryIdFilter);
      }

      // Full period split transactions (before memberId row filtering) for accurate AA balance calculation
      const aaTxRows = db
        .prepare(
          `SELECT t.*, c.name AS category_name
           FROM transactions t
           LEFT JOIN categories c ON c.id = t.category_id
           WHERE ${baseConditions.join(' AND ')} AND t.is_split = 1
           ORDER BY t.occurred_at ASC, t.created_at ASC`
        )
        .all(...baseParams) as any[];
      const scopedSplitTransactions = hydrateTransactionRows(db, ledgerId, aaTxRows);

      // Apply optional memberId filter for exported transaction rows
      const txConditions = [...baseConditions];
      const txParams = [...baseParams];
      if (memberIdFilter) {
        txConditions.push(
          `(EXISTS (SELECT 1 FROM transaction_split_payers sp WHERE sp.transaction_id = t.id AND sp.ledger_id = ? AND sp.member_id = ?)
            OR EXISTS (SELECT 1 FROM transaction_split_participants pt WHERE pt.transaction_id = t.id AND pt.ledger_id = ? AND pt.member_id = ?))`
        );
        txParams.push(ledgerId, memberIdFilter, ledgerId, memberIdFilter);
      }

      const txRows = db
        .prepare(
          `SELECT t.*, c.name AS category_name
           FROM transactions t
           LEFT JOIN categories c ON c.id = t.category_id
           WHERE ${txConditions.join(' AND ')}
           ORDER BY t.occurred_at DESC, t.created_at DESC`
        )
        .all(...txParams) as any[];
      const transactions = hydrateTransactionRows(db, ledgerId, txRows);

      // Filter settlements by date range (and memberId for exported rows)
      const allSettlements = listLedgerSettlements(db, ledgerId);
      const dateScopedSettlements = allSettlements.filter((s) => {
        if (startIso && s.settledAt < startIso) return false;
        if (endIso && s.settledAt > endIso) return false;
        return true;
      });
      const settlements = memberIdFilter
        ? dateScopedSettlements.filter(
            (s) => s.fromMemberId === memberIdFilter || s.toMemberId === memberIdFilter
          )
        : dateScopedSettlements;

      const members = listLedgerMembers(db, ledgerId);
      const memberNameMap = new Map(members.map((m) => [m.id, m.displayName]));

      const accountRows = db
        .prepare('SELECT * FROM accounts WHERE ledger_id = ? ORDER BY sort_order ASC')
        .all(ledgerId) as any[];
      const accountNameMap = new Map<string, string>(accountRows.map((a) => [a.id, a.name]));

      const categoryRows = db
        .prepare('SELECT * FROM categories WHERE ledger_id = ? ORDER BY type ASC, sort_order ASC')
        .all(ledgerId) as any[];

      const tagRows = db
        .prepare('SELECT * FROM tags WHERE ledger_id = ? ORDER BY created_at ASC')
        .all(ledgerId) as any[];
      const tagNameMap = new Map<string, string>(tagRows.map((t) => [t.id, t.name]));

      // Compute scoped AA balances & simplified debts using @bookisle/core integer-cent engine
      const balanceSummary = computeLedgerBalances(
        scopedSplitTransactions,
        dateScopedSettlements,
        members.map((m) => ({ id: m.id, displayName: m.displayName }))
      );
      const allSimplifiedDebts = simplifyDebts(balanceSummary.members);
      const allPairwiseDebts = computePairwiseDebts(scopedSplitTransactions, dateScopedSettlements);

      const exportedMemberBalances = memberIdFilter
        ? balanceSummary.members.filter((b) => b.memberId === memberIdFilter)
        : balanceSummary.members;
      const exportedSimplifiedDebts = memberIdFilter
        ? allSimplifiedDebts.filter(
            (e) => e.fromMemberId === memberIdFilter || e.toMemberId === memberIdFilter
          )
        : allSimplifiedDebts;
      const exportedPairwiseDebts = memberIdFilter
        ? allPairwiseDebts.filter(
            (e) => e.fromMemberId === memberIdFilter || e.toMemberId === memberIdFilter
          )
        : allPairwiseDebts;

      if (format === 'xlsx') {
        const buffer = await buildLedgerExcelBuffer({
          ledgerName: ctx.ledger.name,
          currency: ctx.ledger.currency,
          sheets,
          transactions,
          members,
          memberBalances: exportedMemberBalances,
          simplifiedDebts: exportedSimplifiedDebts,
          settlements,
          accountNameMap,
          tagNameMap,
        });

        reply.header(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        );
        reply.header(
          'Content-Disposition',
          buildXlsxContentDisposition(ctx.ledger.name, query.startDate?.trim(), query.endDate?.trim())
        );
        return reply.send(buffer);
      }

      if (format === 'csv') {
        const headers = [
          '账单ID',
          '时间',
          '类型',
          '分类',
          '金额(元)',
          '币种',
          '账户',
          '转入账户',
          '报销状态',
          '是否AA分账',
          '分账模式',
          'AA分账明细',
          '标签',
          '备注',
        ];

        const csvRows = transactions.map((tx) => {
          let splitDetail = '';
          if (tx.isSplit && tx.splitResult) {
            const payersDesc = tx.splitResult.payers
              .map(
                (p) =>
                  `${memberNameMap.get(p.memberId) ?? p.memberId}:${centsToDecimalString(p.amountCents)}`
              )
              .join(' / ');
            const partsDesc = tx.splitResult.participants
              .map(
                (p) =>
                  `${memberNameMap.get(p.memberId) ?? p.memberId}:${centsToDecimalString(p.amountCents)}`
              )
              .join(' / ');
            splitDetail = `付款[${payersDesc}] 分摊[${partsDesc}]`;
          }

          const tagNames = (tx.tagIds ?? []).map((id) => tagNameMap.get(id) ?? id).join(' / ');
          return [
            tx.id,
            tx.occurredAt,
            transactionTypeLabel(tx.type),
            tx.categoryName ?? '',
            centsToDecimalString(tx.amountCents),
            tx.currency,
            tx.accountId ? (accountNameMap.get(tx.accountId) ?? '') : '',
            tx.toAccountId ? (accountNameMap.get(tx.toAccountId) ?? '') : '',
            tx.reimbursementStatus,
            tx.isSplit ? '是' : '否',
            tx.splitMode ?? '',
            splitDetail,
            tagNames,
            tx.note ?? '',
          ];
        });

        const csvContent = buildCsv(headers, csvRows);
        reply.header('Content-Type', 'text/csv; charset=utf-8');
        reply.header('Content-Disposition', `attachment; filename="bookisle-${ledgerId}.csv"`);
        return reply.send(csvContent);
      }

      const recurringRows = db
        .prepare('SELECT * FROM recurring_rules WHERE ledger_id = ? ORDER BY created_at ASC')
        .all(ledgerId) as any[];
      const templateRows = db
        .prepare('SELECT * FROM quick_templates WHERE ledger_id = ? ORDER BY sort_order ASC')
        .all(ledgerId) as any[];

      const aaSummary: AASummaryResponse = {
        balanced: balanceSummary.balanced,
        totalBalanceCheck: balanceSummary.zeroSumCheckCents,
        members: exportedMemberBalances,
        simplifiedDebts: exportedSimplifiedDebts,
        pairwiseDebts: exportedPairwiseDebts,
        stats: {
          splitTransactionCount: scopedSplitTransactions.length,
          settlementCount: dateScopedSettlements.length,
          totalReceivableCents: balanceSummary.totalReceivableCents,
          totalPayableCents: balanceSummary.totalPayableCents,
          simplifiedTransferCount: exportedSimplifiedDebts.length,
          pairwiseTransferCount: exportedPairwiseDebts.length,
        },
      };

      const payload = {
        exportedAt: nowIso(),
        version: '1.0.0',
        filters: {
          startDate: query.startDate ?? null,
          endDate: query.endDate ?? null,
          types: typesFilter,
          onlySplit,
          memberId: memberIdFilter,
          categoryId: categoryIdFilter,
        },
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
        },
        members,
        accounts: accountRows.map((a) => ({
          id: a.id,
          name: a.name,
          type: a.type,
          initialBalanceCents: Number(a.initial_balance_cents),
          icon: a.icon,
          color: a.color,
          isArchived: Boolean(a.is_archived),
        })),
        categories: categoryRows.map((c) => ({
          id: c.id,
          name: c.name,
          type: c.type,
          icon: c.icon,
          color: c.color,
          isSystem: Boolean(c.is_system),
        })),
        tags: tagRows.map((t) => ({
          id: t.id,
          name: t.name,
          color: t.color,
        })),
        transactions,
        settlements,
        recurringRules: recurringRows.map(mapRecurringRow),
        templates: templateRows.map((t) => ({
          id: t.id,
          name: t.name,
          type: t.type,
          amountCents: t.amount_cents === null ? null : Number(t.amount_cents),
          categoryId: t.category_id,
          accountId: t.account_id,
          toAccountId: t.to_account_id,
          note: t.note,
          isSplit: Boolean(t.is_split),
        })),
        aaSummary,
      };

      reply.header('Content-Type', 'application/json; charset=utf-8');
      reply.header('Content-Disposition', `attachment; filename="bookisle-${ledgerId}.json"`);
      return reply.send(payload);
    }
  );
}
