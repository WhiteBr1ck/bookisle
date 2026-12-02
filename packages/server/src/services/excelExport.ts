import ExcelJS from 'exceljs';
import {
  centsToDecimalString,
  type DebtEdge,
  type MemberBalance,
  type MemberRole,
  type ReimbursementStatus,
  type Settlement,
  type SplitMode,
} from '@bookisle/core';
import type { LedgerMemberDto } from './ledgerService.js';
import { transactionTypeLabel, type TransactionDto } from './transactionService.js';

export type ExportSheetKey = 'transactions' | 'aa' | 'settlements' | 'summary';

export const ALL_EXPORT_SHEETS: readonly ExportSheetKey[] = [
  'transactions',
  'aa',
  'settlements',
  'summary',
];

export interface ExportExcelInput {
  ledgerName: string;
  currency: string;
  sheets: ExportSheetKey[];
  transactions: TransactionDto[];
  members: LedgerMemberDto[];
  memberBalances: MemberBalance[];
  simplifiedDebts: DebtEdge[];
  settlements: Settlement[];
  accountNameMap: Map<string, string>;
  tagNameMap: Map<string, string>;
}

const FONT_FAMILY = 'Microsoft YaHei';

const HEADER_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF2F2F2' },
};

const SECTION_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFE9E9E9' },
};

const TOTAL_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF8F8F8' },
};

const HEADER_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFD1D5DB' } },
  bottom: { style: 'thin', color: { argb: 'FF9CA3AF' } },
  left: { style: 'thin', color: { argb: 'FFE5E7EB' } },
  right: { style: 'thin', color: { argb: 'FFE5E7EB' } },
};

const CELL_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'hair', color: { argb: 'FFE5E7EB' } },
  bottom: { style: 'hair', color: { argb: 'FFE5E7EB' } },
  left: { style: 'hair', color: { argb: 'FFE5E7EB' } },
  right: { style: 'hair', color: { argb: 'FFE5E7EB' } },
};

const TOTAL_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FF9CA3AF' } },
  bottom: { style: 'thin', color: { argb: 'FF9CA3AF' } },
  left: { style: 'hair', color: { argb: 'FFE5E7EB' } },
  right: { style: 'hair', color: { argb: 'FFE5E7EB' } },
};

const MONEY_NUM_FMT = '#,##0.00';
const PERCENT_NUM_FMT = '0.00%';
const INT_NUM_FMT = '#,##0';

function centsToExcelNumber(cents: number): number {
  return Number(centsToDecimalString(cents));
}

function formatDisplayDateTime(iso: string): string {
  if (!iso) return '';
  if (iso.length >= 16 && iso.includes('T')) {
    return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
  }
  return iso.slice(0, 10);
}

function reimbursementLabel(status: ReimbursementStatus): string {
  switch (status) {
    case 'pending':
      return '待报销';
    case 'reimbursed':
      return '已报销';
    default:
      return '无';
  }
}

function splitModeLabel(mode: SplitMode | null | undefined): string {
  switch (mode) {
    case 'equal':
      return '均摊';
    case 'percentage':
      return '按比例';
    case 'shares':
      return '按份额';
    case 'exact':
      return '指定金额';
    default:
      return '';
  }
}

function memberRoleLabel(role: MemberRole): string {
  switch (role) {
    case 'owner':
      return '所有者';
    case 'admin':
      return '管理员';
    case 'editor':
      return '编辑者';
    case 'viewer':
      return '只读';
  }
}

function styleHeaderRow(row: ExcelJS.Row, colCount: number): void {
  row.height = 24;
  for (let col = 1; col <= colCount; col++) {
    const cell = row.getCell(col);
    cell.fill = HEADER_FILL;
    cell.font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: 'FF1F2937' } };
    cell.border = HEADER_BORDER;
    cell.alignment = { vertical: 'middle', horizontal: cell.alignment?.horizontal ?? 'left' };
  }
}

function styleSectionRow(row: ExcelJS.Row, colCount: number): void {
  row.height = 24;
  for (let col = 1; col <= colCount; col++) {
    const cell = row.getCell(col);
    cell.fill = SECTION_FILL;
    cell.font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: 'FF111827' } };
    cell.border = HEADER_BORDER;
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
  }
}

function styleDataRow(row: ExcelJS.Row, colCount: number, rightCols: Set<number> = new Set()): void {
  row.height = 21;
  for (let col = 1; col <= colCount; col++) {
    const cell = row.getCell(col);
    cell.font = { name: FONT_FAMILY, size: 10, color: { argb: 'FF1F2937' } };
    cell.border = CELL_BORDER;
    cell.alignment = {
      vertical: 'middle',
      horizontal: rightCols.has(col) ? 'right' : 'left',
      wrapText: false,
    };
  }
}

function styleTotalRow(row: ExcelJS.Row, colCount: number, rightCols: Set<number> = new Set()): void {
  row.height = 22;
  for (let col = 1; col <= colCount; col++) {
    const cell = row.getCell(col);
    cell.fill = TOTAL_FILL;
    cell.font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: 'FF111827' } };
    cell.border = TOTAL_BORDER;
    cell.alignment = {
      vertical: 'middle',
      horizontal: rightCols.has(col) ? 'right' : 'left',
    };
  }
}

function buildTransactionsSheet(workbook: ExcelJS.Workbook, input: ExportExcelInput): void {
  const ws = workbook.addWorksheet('账单明细', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  const memberNameMap = new Map(input.members.map((m) => [m.id, m.displayName]));

  ws.columns = [
    { header: '日期', key: 'date', width: 19 },
    { header: '类型', key: 'type', width: 10 },
    { header: '分类', key: 'category', width: 14 },
    { header: '备注', key: 'note', width: 28 },
    { header: '金额(元)', key: 'amount', width: 14 },
    { header: '账户', key: 'account', width: 14 },
    { header: '转入账户', key: 'toAccount', width: 14 },
    { header: '标签', key: 'tags', width: 18 },
    { header: '报销状态', key: 'reimbursement', width: 12 },
    { header: '是否AA', key: 'isSplit', width: 10 },
    { header: '付款/收款人', key: 'payers', width: 26 },
    { header: '分摊方式', key: 'splitMode', width: 12 },
    { header: '分摊明细', key: 'splitDetail', width: 38 },
  ];

  const headerRow = ws.getRow(1);
  headerRow.getCell(5).alignment = { horizontal: 'right', vertical: 'middle' };
  styleHeaderRow(headerRow, 13);

  const rightCols = new Set([5]);

  for (const tx of input.transactions) {
    let payersText = '';
    let splitDetailText = '';
    if (tx.isSplit && tx.splitResult) {
      payersText = tx.splitResult.payers
        .map((p) => `${memberNameMap.get(p.memberId) ?? p.memberId} ${centsToDecimalString(p.amountCents)}`)
        .join(' / ');
      splitDetailText = tx.splitResult.participants
        .map((p) => `${memberNameMap.get(p.memberId) ?? p.memberId} ${centsToDecimalString(p.amountCents)}`)
        .join(' / ');
    }

    const tagsText = (tx.tagIds ?? []).map((id) => input.tagNameMap.get(id) ?? id).join(', ');
    const accountName = tx.accountId ? (input.accountNameMap.get(tx.accountId) ?? '') : '';
    const toAccountName = tx.toAccountId ? (input.accountNameMap.get(tx.toAccountId) ?? '') : '';

    const row = ws.addRow({
      date: formatDisplayDateTime(tx.occurredAt),
      type: transactionTypeLabel(tx.type),
      category: tx.categoryName ?? '',
      note: tx.note ?? '',
      amount: centsToExcelNumber(tx.amountCents),
      account: accountName,
      toAccount: toAccountName,
      tags: tagsText,
      reimbursement: reimbursementLabel(tx.reimbursementStatus),
      isSplit: tx.isSplit ? '是' : '否',
      payers: payersText,
      splitMode: tx.isSplit ? splitModeLabel(tx.splitMode) : '',
      splitDetail: splitDetailText,
    });

    styleDataRow(row, 13, rightCols);
    row.getCell(5).numFmt = MONEY_NUM_FMT;
  }
}

function buildAASheet(workbook: ExcelJS.Workbook, input: ExportExcelInput): void {
  const ws = workbook.addWorksheet('AA结算汇总', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  const memberMap = new Map(input.members.map((m) => [m.id, m]));

  ws.columns = [
    { key: 'col1', width: 20 },
    { key: 'col2', width: 22 },
    { key: 'col3', width: 16 },
    { key: 'col4', width: 16 },
    { key: 'col5', width: 16 },
    { key: 'col6', width: 12 },
  ];

  // Section 1: 成员净余额
  const headerRow = ws.addRow(['成员', '身份', '实付', '应摊', '净余额(元)', '状态']);
  for (const col of [3, 4, 5]) {
    headerRow.getCell(col).alignment = { horizontal: 'right', vertical: 'middle' };
  }
  styleHeaderRow(headerRow, 6);

  const moneyCols = new Set([3, 4, 5]);
  for (const bal of input.memberBalances) {
    const member = memberMap.get(bal.memberId);
    const displayName = member?.displayName ?? bal.displayName ?? bal.memberId;
    const identity = member
      ? `${member.isVirtual ? '离线成员' : '已绑定账号'} ${memberRoleLabel(member.role)}`
      : '成员';
    const status = bal.netBalanceCents > 0 ? '应收' : bal.netBalanceCents < 0 ? '应付' : '已结清';

    const row = ws.addRow([
      displayName,
      identity,
      centsToExcelNumber(bal.totalPaidCents),
      centsToExcelNumber(bal.totalShareCents),
      centsToExcelNumber(bal.netBalanceCents),
      status,
    ]);
    styleDataRow(row, 6, moneyCols);
    row.getCell(3).numFmt = MONEY_NUM_FMT;
    row.getCell(4).numFmt = MONEY_NUM_FMT;
    row.getCell(5).numFmt = MONEY_NUM_FMT;
  }

  // Blank separator row
  ws.addRow([]);

  // Section 2: 简化结算建议
  const sectionTitleRow = ws.addRow(['简化结算建议']);
  styleSectionRow(sectionTitleRow, 3);

  const debtHeaderRow = ws.addRow(['付款方', '收款方', '转账金额(元)']);
  debtHeaderRow.getCell(3).alignment = { horizontal: 'right', vertical: 'middle' };
  styleHeaderRow(debtHeaderRow, 3);

  if (input.simplifiedDebts.length === 0) {
    const emptyRow = ws.addRow(['已全部结清', '', null]);
    styleDataRow(emptyRow, 3);
  } else {
    for (const edge of input.simplifiedDebts) {
      const fromName = memberMap.get(edge.fromMemberId)?.displayName ?? edge.fromMemberId;
      const toName = memberMap.get(edge.toMemberId)?.displayName ?? edge.toMemberId;
      const row = ws.addRow([fromName, toName, centsToExcelNumber(edge.amountCents)]);
      styleDataRow(row, 3, new Set([3]));
      row.getCell(3).numFmt = MONEY_NUM_FMT;
    }
  }
}

function buildSettlementsSheet(workbook: ExcelJS.Workbook, input: ExportExcelInput): void {
  const ws = workbook.addWorksheet('结算记录', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  const memberNameMap = new Map(input.members.map((m) => [m.id, m.displayName]));

  ws.columns = [
    { header: '结算日期', key: 'settledAt', width: 19 },
    { header: '付款方', key: 'from', width: 18 },
    { header: '收款方', key: 'to', width: 18 },
    { header: '金额(元)', key: 'amount', width: 16 },
    { header: '备注', key: 'note', width: 32 },
  ];

  const headerRow = ws.getRow(1);
  headerRow.getCell(4).alignment = { horizontal: 'right', vertical: 'middle' };
  styleHeaderRow(headerRow, 5);

  const rightCols = new Set([4]);
  for (const s of input.settlements) {
    const row = ws.addRow({
      settledAt: formatDisplayDateTime(s.settledAt),
      from: memberNameMap.get(s.fromMemberId) ?? s.fromMemberId,
      to: memberNameMap.get(s.toMemberId) ?? s.toMemberId,
      amount: centsToExcelNumber(s.amountCents),
      note: s.note ?? '',
    });
    styleDataRow(row, 5, rightCols);
    row.getCell(4).numFmt = MONEY_NUM_FMT;
  }
}

function buildSummarySheet(workbook: ExcelJS.Workbook, input: ExportExcelInput): void {
  const ws = workbook.addWorksheet('分类与月度统计', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  ws.columns = [
    { key: 'col1', width: 20 },
    { key: 'col2', width: 16 },
    { key: 'col3', width: 16 },
    { key: 'col4', width: 16 },
    { key: 'col5', width: 12 },
  ];

  const expenseCats = new Map<string, { name: string; count: number; total: bigint }>();
  const incomeCats = new Map<string, { name: string; count: number; total: bigint }>();
  const monthlyMap = new Map<string, { month: string; income: bigint; expense: bigint; count: number }>();

  let totalExpense = 0n;
  let totalExpenseCount = 0;
  let totalIncome = 0n;
  let totalIncomeCount = 0;

  for (const tx of input.transactions) {
    const amt = BigInt(tx.amountCents);
    const monthKey = tx.occurredAt.slice(0, 7);
    let mBucket = monthlyMap.get(monthKey);
    if (!mBucket) {
      mBucket = { month: monthKey, income: 0n, expense: 0n, count: 0 };
      monthlyMap.set(monthKey, mBucket);
    }
    mBucket.count += 1;

    if (tx.type === 'expense' || tx.type === 'reimbursement') {
      totalExpense += amt;
      totalExpenseCount += 1;
      mBucket.expense += amt;
      const key = tx.categoryId ?? '__uncategorized__';
      const existing = expenseCats.get(key) ?? {
        name: tx.categoryName ?? '未分类',
        count: 0,
        total: 0n,
      };
      existing.count += 1;
      existing.total += amt;
      expenseCats.set(key, existing);
    } else if (tx.type === 'income' || tx.type === 'refund') {
      totalIncome += amt;
      totalIncomeCount += 1;
      mBucket.income += amt;
      const key = tx.categoryId ?? '__uncategorized__';
      const existing = incomeCats.get(key) ?? {
        name: tx.categoryName ?? '未分类',
        count: 0,
        total: 0n,
      };
      existing.count += 1;
      existing.total += amt;
      incomeCats.set(key, existing);
    }
  }

  // Section 1: 支出分类汇总
  const expTitle = ws.addRow(['支出分类汇总']);
  styleSectionRow(expTitle, 4);

  const expHeader = ws.addRow(['分类', '笔数', '金额(元)', '占比']);
  for (const col of [2, 3, 4]) {
    expHeader.getCell(col).alignment = { horizontal: 'right', vertical: 'middle' };
  }
  styleHeaderRow(expHeader, 4);

  const expRows = Array.from(expenseCats.values()).sort((a, b) =>
    a.total === b.total ? 0 : a.total > b.total ? -1 : 1
  );
  for (const item of expRows) {
    const ratio = totalExpense > 0n ? Number((item.total * 10_000n) / totalExpense) / 10_000 : 0;
    const row = ws.addRow([item.name, item.count, centsToExcelNumber(Number(item.total)), ratio]);
    styleDataRow(row, 4, new Set([2, 3, 4]));
    row.getCell(2).numFmt = INT_NUM_FMT;
    row.getCell(3).numFmt = MONEY_NUM_FMT;
    row.getCell(4).numFmt = PERCENT_NUM_FMT;
  }
  const expTotalRow = ws.addRow([
    '合计',
    totalExpenseCount,
    centsToExcelNumber(Number(totalExpense)),
    totalExpense > 0n ? 1 : 0,
  ]);
  styleTotalRow(expTotalRow, 4, new Set([2, 3, 4]));
  expTotalRow.getCell(2).numFmt = INT_NUM_FMT;
  expTotalRow.getCell(3).numFmt = MONEY_NUM_FMT;
  expTotalRow.getCell(4).numFmt = PERCENT_NUM_FMT;

  ws.addRow([]);

  // Section 2: 收入分类汇总
  const incTitle = ws.addRow(['收入分类汇总']);
  styleSectionRow(incTitle, 4);

  const incHeader = ws.addRow(['分类', '笔数', '金额(元)', '占比']);
  for (const col of [2, 3, 4]) {
    incHeader.getCell(col).alignment = { horizontal: 'right', vertical: 'middle' };
  }
  styleHeaderRow(incHeader, 4);

  const incRows = Array.from(incomeCats.values()).sort((a, b) =>
    a.total === b.total ? 0 : a.total > b.total ? -1 : 1
  );
  for (const item of incRows) {
    const ratio = totalIncome > 0n ? Number((item.total * 10_000n) / totalIncome) / 10_000 : 0;
    const row = ws.addRow([item.name, item.count, centsToExcelNumber(Number(item.total)), ratio]);
    styleDataRow(row, 4, new Set([2, 3, 4]));
    row.getCell(2).numFmt = INT_NUM_FMT;
    row.getCell(3).numFmt = MONEY_NUM_FMT;
    row.getCell(4).numFmt = PERCENT_NUM_FMT;
  }
  const incTotalRow = ws.addRow([
    '合计',
    totalIncomeCount,
    centsToExcelNumber(Number(totalIncome)),
    totalIncome > 0n ? 1 : 0,
  ]);
  styleTotalRow(incTotalRow, 4, new Set([2, 3, 4]));
  incTotalRow.getCell(2).numFmt = INT_NUM_FMT;
  incTotalRow.getCell(3).numFmt = MONEY_NUM_FMT;
  incTotalRow.getCell(4).numFmt = PERCENT_NUM_FMT;

  ws.addRow([]);

  // Section 3: 按月收支结余
  const monthTitle = ws.addRow(['按月收支结余']);
  styleSectionRow(monthTitle, 5);

  const monthHeader = ws.addRow(['月份', '收入(元)', '支出(元)', '结余(元)', '笔数']);
  for (const col of [2, 3, 4, 5]) {
    monthHeader.getCell(col).alignment = { horizontal: 'right', vertical: 'middle' };
  }
  styleHeaderRow(monthHeader, 5);

  const sortedMonths = Array.from(monthlyMap.values()).sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0));
  let totalMonthsCount = 0;
  for (const m of sortedMonths) {
    totalMonthsCount += m.count;
    const row = ws.addRow([
      m.month,
      centsToExcelNumber(Number(m.income)),
      centsToExcelNumber(Number(m.expense)),
      centsToExcelNumber(Number(m.income - m.expense)),
      m.count,
    ]);
    styleDataRow(row, 5, new Set([2, 3, 4, 5]));
    row.getCell(2).numFmt = MONEY_NUM_FMT;
    row.getCell(3).numFmt = MONEY_NUM_FMT;
    row.getCell(4).numFmt = MONEY_NUM_FMT;
    row.getCell(5).numFmt = INT_NUM_FMT;
  }

  const monthTotalRow = ws.addRow([
    '合计',
    centsToExcelNumber(Number(totalIncome)),
    centsToExcelNumber(Number(totalExpense)),
    centsToExcelNumber(Number(totalIncome - totalExpense)),
    totalMonthsCount,
  ]);
  styleTotalRow(monthTotalRow, 5, new Set([2, 3, 4, 5]));
  monthTotalRow.getCell(2).numFmt = MONEY_NUM_FMT;
  monthTotalRow.getCell(3).numFmt = MONEY_NUM_FMT;
  monthTotalRow.getCell(4).numFmt = MONEY_NUM_FMT;
  monthTotalRow.getCell(5).numFmt = INT_NUM_FMT;
}

export async function buildLedgerExcelBuffer(input: ExportExcelInput): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = '簿屿 BookIsle';
  workbook.created = new Date();
  workbook.modified = new Date();

  const sheetSet = new Set(input.sheets);

  for (const sheetKey of ALL_EXPORT_SHEETS) {
    if (!sheetSet.has(sheetKey)) continue;
    switch (sheetKey) {
      case 'transactions':
        buildTransactionsSheet(workbook, input);
        break;
      case 'aa':
        buildAASheet(workbook, input);
        break;
      case 'settlements':
        buildSettlementsSheet(workbook, input);
        break;
      case 'summary':
        buildSummarySheet(workbook, input);
        break;
    }
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
