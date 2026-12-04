import * as React from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Printer } from 'lucide-react';
import { api } from '../lib/api';
import {
  formatMoney,
  formatMonthLabel,
  getMemberNetCents,
  monthDateRange,
  shiftMonth,
} from '../lib/format';
import type { AASummaryDTO, TransactionDTO } from '../lib/types';
import { cn } from '../lib/utils';
import { formatTemplate, useT } from '../i18n';
import { useLedgerStore } from '../store/useLedgerStore';
import { useUiStore } from '../store/useUiStore';
import { Panel } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { MonthYearPicker } from '../components/ui/date-picker';
import { TransactionsListSkeleton } from '../components/ui/skeleton';
import { AnimatedMoney, TextSwap } from '../components/ui/transitions';

/**
 * Simple Mode — Stream View (`流水`).
 * Airy single-row month & summary strip + clean day-grouped transaction list.
 */
export function SimpleStreamView() {
  const { t, locale } = useT();
  const activeLedgerId = useLedgerStore((s) => s.activeLedgerId);
  const categories = useLedgerStore((s) => s.categories);
  const accounts = useLedgerStore((s) => s.accounts);
  const members = useLedgerStore((s) => s.members);
  const revision = useLedgerStore((s) => s.revision);

  const month = useUiStore((s) => s.selectedMonth);
  const setMonth = useUiStore((s) => s.setSelectedMonth);
  const year = useUiStore((s) => s.selectedYear);
  const setYear = useUiStore((s) => s.setSelectedYear);
  const setSimpleTab = useUiStore((s) => s.setSimpleTab);
  const openTxEditor = useUiStore((s) => s.openTxEditor);
  const openReceiptModal = useUiStore((s) => s.openReceiptModal);

  const [transactions, setTransactions] = React.useState<TransactionDTO[]>([]);
  const [aaSummary, setAASummary] = React.useState<AASummaryDTO | null>(null);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    if (!activeLedgerId) return;
    let cancelled = false;
    setLoading(true);
    const range = monthDateRange(month);
    Promise.all([
      api
        .listTransactions(activeLedgerId, {
          startDate: range.startDate,
          endDate: range.endDate,
          pageSize: 300,
        })
        .catch(() => ({ transactions: [], total: 0 })),
      api.getAASummary(activeLedgerId).catch(() => null),
    ]).then(([txRes, aaRes]) => {
      if (cancelled) return;
      setTransactions(txRes.transactions);
      setAASummary(aaRes);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [activeLedgerId, month, revision]);

  const { monthExpense, monthIncome, groupedDays } = React.useMemo(() => {
    let expense = 0;
    let income = 0;
    const map = new Map<
      string,
      { date: string; expenseCents: number; incomeCents: number; items: TransactionDTO[] }
    >();

    for (const tx of transactions) {
      const dateKey = tx.occurredAt.slice(0, 10);
      let bucket = map.get(dateKey);
      if (!bucket) {
        bucket = { date: dateKey, expenseCents: 0, incomeCents: 0, items: [] };
        map.set(dateKey, bucket);
      }
      bucket.items.push(tx);
      if (tx.type === 'expense' || tx.type === 'reimbursement') {
        expense += tx.amountCents;
        bucket.expenseCents += tx.amountCents;
      } else if (tx.type === 'income' || tx.type === 'refund') {
        income += tx.amountCents;
        bucket.incomeCents += tx.amountCents;
      }
    }

    const groups = Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
    return { monthExpense: expense, monthIncome: income, groupedDays: groups };
  }, [transactions]);

  const pendingTransfers = aaSummary?.simplifiedDebts.length ?? 0;
  const totalReceivable = React.useMemo(() => {
    if (!aaSummary) return 0;
    if (typeof aaSummary.stats?.totalReceivableCents === 'number') {
      return aaSummary.stats.totalReceivableCents;
    }
    return aaSummary.members.reduce((acc, m) => acc + Math.max(0, getMemberNetCents(m)), 0);
  }, [aaSummary]);

  const catName = (id: string | null) =>
    id ? categories.find((c) => c.id === id)?.name ?? t.common.none : t.common.none;
  const accName = (id: string | null | undefined) =>
    id ? accounts.find((a) => a.id === id)?.name ?? '' : '';
  const memberName = (id: string) => members.find((m) => m.id === id)?.displayName ?? '';

  return (
    <div className="space-y-4" data-testid="simple-stream-view">
      {/* Single-Row Top Summary Bar: < YYYY年MM月 > + Expense / Income / Clickable Pending AA */}
      <Panel className="px-3.5 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Persisted Month Picker */}
          <div className="inline-flex items-center rounded-[8px] border border-gray-6 bg-well p-[3px]">
            <button
              type="button"
              onClick={() => setMonth(shiftMonth(month, -1))}
              className="t-btn flex h-7 w-7 items-center justify-center rounded-[5px] text-gray-11 hover:bg-card hover:text-gray-12"
              aria-label="Prev month"
              data-testid="simple-month-prev"
            >
              <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.6} />
            </button>
            <MonthYearPicker
              mode="month"
              month={month}
              year={year}
              onSelectMonth={setMonth}
              onSelectYear={setYear}
              className="min-w-[100px] hover:bg-card"
              triggerLabel={
                <TextSwap textKey={`${month}-${locale}`}>
                  {formatMonthLabel(month, locale)}
                </TextSwap>
              }
              testId="simple-month-picker"
            />
            <button
              type="button"
              onClick={() => setMonth(shiftMonth(month, 1))}
              className="t-btn flex h-7 w-7 items-center justify-center rounded-[5px] text-gray-11 hover:bg-card hover:text-gray-12"
              aria-label="Next month"
              data-testid="simple-month-next"
            >
              <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.6} />
            </button>
          </div>

          {/* Compact Financial Summary + Clickable Pending AA Jump */}
          <div className="flex flex-wrap items-center gap-4 text-xs money-num">
            <div className="flex items-center gap-1.5">
              <span className="text-gray-11">{t.calendar.dayExpense}</span>
              <AnimatedMoney
                value={monthExpense > 0 ? `-${formatMoney(monthExpense)}` : formatMoney(0)}
                className="text-base font-semibold text-gray-12"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-gray-11">{t.calendar.dayIncome}</span>
              <AnimatedMoney
                value={
                  monthIncome > 0 ? formatMoney(monthIncome, { showSign: true }) : formatMoney(0)
                }
                className="text-base font-semibold text-jade-11"
              />
            </div>

            <button
              type="button"
              onClick={() => setSimpleTab('aa')}
              className="t-btn inline-flex items-center gap-1.5 rounded-[7px] border border-gray-6 bg-well px-2.5 py-1 text-xs font-medium text-gray-12 hover:border-gray-8 hover:bg-gray-4"
              data-testid="simple-pending-aa-btn"
            >
              <span className="text-gray-11">{t.interfaceMode.pendingAA}</span>
              <span className="money-num font-semibold text-gray-12">
                {pendingTransfers === 0
                  ? t.aa.allSettled
                  : `${formatTemplate(t.aa.transferCount, { count: pendingTransfers })} ${formatMoney(totalReceivable)}`}
              </span>
              <ArrowRight className="h-3 w-3 text-gray-11" strokeWidth={1.6} />
            </button>
          </div>
        </div>
      </Panel>

      {/* Day-Grouped Clean Transaction Stream */}
      {loading ? (
        <Panel className="overflow-hidden">
          <TransactionsListSkeleton rows={6} />
        </Panel>
      ) : groupedDays.length === 0 ? (
        <Panel className="p-10 text-center text-xs text-gray-11">{t.tx.noTransactions}</Panel>
      ) : (
        <div className="space-y-3" data-testid="simple-day-groups">
          {groupedDays.map((group) => (
            <Panel key={group.date} className="overflow-hidden">
              <div className="flex items-center justify-between gap-2 border-b border-gray-6 bg-rail px-4 py-2 text-xs">
                <span className="money-num font-semibold text-gray-12">{group.date}</span>
                <div className="money-num flex items-center gap-3 text-gray-11">
                  {group.expenseCents > 0 && (
                    <span>
                      {t.calendar.dayExpense} -{formatMoney(group.expenseCents)}
                    </span>
                  )}
                  {group.incomeCents > 0 && (
                    <span className="text-jade-11">
                      {t.calendar.dayIncome} +{formatMoney(group.incomeCents)}
                    </span>
                  )}
                </div>
              </div>

              <div className="divide-y divide-gray-6">
                {group.items.map((tx) => {
                  const isPositive = tx.type === 'income' || tx.type === 'refund';
                  const isTransfer = tx.type === 'transfer';
                  const payers = tx.splitResult?.payers ?? [];
                  const payerLabel =
                    payers.length > 0
                      ? payers.map((p) => memberName(p.memberId)).filter(Boolean).join(', ')
                      : '';
                  return (
                    <div
                      key={tx.id}
                      className="flex items-center gap-2 px-4 py-2.5 transition-colors hover:bg-gray-2"
                      data-testid={`simple-tx-row-${tx.id}`}
                    >
                      <button
                        type="button"
                        onClick={() => openTxEditor({ tx })}
                        className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-base font-medium text-gray-12">
                              {tx.note ||
                                (isTransfer
                                  ? `${accName(tx.fromAccountId ?? tx.accountId)} -> ${accName(tx.toAccountId)}`
                                  : tx.categoryName || catName(tx.categoryId))}
                            </span>
                            {tx.isSplit && (
                              <Badge variant="strong">
                                {t.tx.splitTag}
                                {tx.splitMode ? ` ${t.split.modes[tx.splitMode]}` : ''}
                              </Badge>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-gray-11">
                            {!isTransfer && <span>{catName(tx.categoryId)}</span>}
                            {payerLabel && (
                              <span>
                                {isPositive ? t.tx.receiver : t.tx.payer} {payerLabel}
                              </span>
                            )}
                          </div>
                        </div>

                        <span
                          className={cn(
                            'money-num shrink-0 text-right text-base font-semibold',
                            isPositive
                              ? 'text-jade-11'
                              : isTransfer
                                ? 'text-gray-11'
                                : 'text-gray-12',
                          )}
                        >
                          {isPositive
                            ? formatMoney(tx.amountCents, { showSign: true })
                            : isTransfer
                              ? formatMoney(tx.amountCents)
                              : `-${formatMoney(tx.amountCents)}`}
                        </span>
                      </button>

                      <Button
                        variant="ghost"
                        size="iconSm"
                        onClick={() => openReceiptModal(tx)}
                        title={t.tx.printReceipt}
                        aria-label={t.tx.printReceipt}
                        className="text-gray-10 hover:text-gray-12"
                        data-testid={`simple-print-receipt-${tx.id}`}
                      >
                        <Printer className="h-3.5 w-3.5" strokeWidth={1.5} />
                      </Button>
                    </div>
                  );
                })}
              </div>
            </Panel>
          ))}
        </div>
      )}
    </div>
  );
}
