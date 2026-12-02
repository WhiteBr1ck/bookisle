import * as React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Filter,
  Paperclip,
  Printer,
  Zap,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  formatMoney,
  formatMonthLabel,
  formatShortDate,
  formatYearLabel,
  getInitials,
  getMemberNetCents,
  monthDateRange,
  shiftMonth,
  yearDateRange,
} from '../lib/format';
import type { AASummaryDTO, LedgerSummaryDTO, TransactionDTO } from '../lib/types';
import { cn } from '../lib/utils';
import { formatTemplate, useT } from '../i18n';
import { useLedgerStore } from '../store/useLedgerStore';
import { applyCustomOrder, useUiStore, type DashboardPeriodMode } from '../store/useUiStore';
import { Panel, PanelBody, PanelHeader } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { SegmentedControl } from '../components/ui/tabs';
import { MonthYearPicker } from '../components/ui/date-picker';
import { DashboardSkeleton } from '../components/ui/skeleton';
import { DuotoneIcon, KubaiIcon } from '../components/icons/KubaiIcons';
import { AnimatedMoney, TextSwap } from '../components/ui/transitions';

const MONO_SEG_COLORS = [
  'var(--gray-12)',
  'var(--gray-10)',
  'var(--gray-8)',
  'var(--gray-6)',
  'var(--gray-5)',
];

const RING_STEP_COLORS = [
  'var(--gray-12)',
  'var(--gray-9)',
  'var(--gray-7)',
  'var(--gray-5)',
  'var(--gray-11)',
  'var(--gray-8)',
];

type OverviewSubTab = 'all' | 'charts' | 'aa' | 'recent';

function FiveBarMeter({ pct }: { pct: number }) {
  const filled = pct <= 0 ? 0 : Math.min(5, Math.max(1, Math.round((pct / 100) * 5)));
  return (
    <div className="inline-flex items-center gap-[3px]" aria-hidden="true">
      {[0, 1, 2, 3, 4].map((idx) => (
        <span
          key={idx}
          className={cn(
            'h-3.5 w-[4px] rounded-[1.5px] transition-colors',
            idx < filled ? 'bg-gray-12' : 'bg-gray-4',
          )}
        />
      ))}
    </div>
  );
}

/**
 * Monochrome Sculptural Radial Ring for AA Member Split Summary.
 * Renders stepped monochrome arc segments proportional to member balance activity
 * so it remains crisp and high-contrast in both Light & Dark modes.
 */
function AARadialRing({
  members,
  pendingTransfers,
  centerLabel,
}: {
  members: Array<{ memberId: string; weight: number }>;
  pendingTransfers: number;
  centerLabel: string;
}) {
  const cx = 56;
  const cy = 56;
  const r = 42;
  const circumference = 2 * Math.PI * r;
  const gap = 6;

  const active = members.filter((m) => m.weight > 0);
  const slices =
    active.length > 0
      ? active.slice(0, 6)
      : Array.from({ length: Math.max(3, Math.min(5, members.length || 4)) }, (_, i) => ({
          memberId: `s-${i}`,
          weight: 1,
        }));

  const totalWeight = slices.reduce((acc, s) => acc + s.weight, 0);
  const usableCircumference = Math.max(24, circumference - gap * slices.length);

  let cumulativeOffset = 0;
  const arcs = slices.map((slice, idx) => {
    const rawLen = (slice.weight / totalWeight) * usableCircumference;
    const len = Math.max(8, rawLen);
    const offset = -cumulativeOffset;
    cumulativeOffset += len + gap;
    return {
      key: slice.memberId,
      len,
      offset,
      color: RING_STEP_COLORS[idx % RING_STEP_COLORS.length],
    };
  });

  return (
    <div className="relative flex h-[112px] w-[112px] shrink-0 items-center justify-center">
      <svg viewBox="0 0 112 112" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle
          cx={cx}
          cy={cy}
          r={r}
          fill="none"
          stroke="var(--gray-4)"
          strokeWidth="10"
          opacity="0.45"
        />
        {arcs.map((arc) => (
          <circle
            key={arc.key}
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke={arc.color}
            strokeWidth="10"
            strokeLinecap="round"
            strokeDasharray={`${arc.len} ${Math.max(1, circumference - arc.len)}`}
            strokeDashoffset={arc.offset}
          />
        ))}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="money-num text-title font-semibold text-gray-12">
          {pendingTransfers}
        </span>
        <span className="text-xs text-gray-11">{centerLabel}</span>
      </div>
    </div>
  );
}

export function DashboardView() {
  const { t, locale } = useT();
  const activeLedgerId = useLedgerStore((s) => s.activeLedgerId);
  const categories = useLedgerStore((s) => s.categories);
  const accounts = useLedgerStore((s) => s.accounts);
  const members = useLedgerStore((s) => s.members);
  const templates = useLedgerStore((s) => s.templates);
  const revision = useLedgerStore((s) => s.revision);

  const templateOrder = useUiStore((s) => s.templateOrder);
  const navigate = useUiStore((s) => s.navigate);
  const openTxEditor = useUiStore((s) => s.openTxEditor);
  const openMemberTrace = useUiStore((s) => s.openMemberTrace);
  const openReceiptModal = useUiStore((s) => s.openReceiptModal);

  // Persisted period selection across navigation
  const periodMode = useUiStore((s) => s.dashboardPeriodMode);
  const setPeriodMode = useUiStore((s) => s.setDashboardPeriodMode);
  const month = useUiStore((s) => s.selectedMonth);
  const setMonth = useUiStore((s) => s.setSelectedMonth);
  const year = useUiStore((s) => s.selectedYear);
  const setYear = useUiStore((s) => s.setSelectedYear);

  const [subTab, setSubTab] = React.useState<OverviewSubTab>('all');
  const [hoveredColId, setHoveredColId] = React.useState<string | null>(null);
  const [summary, setSummary] = React.useState<LedgerSummaryDTO | null>(null);
  const [aaSummary, setAASummary] = React.useState<AASummaryDTO | null>(null);
  const [recentTxs, setRecentTxs] = React.useState<TransactionDTO[]>([]);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    if (!activeLedgerId) return;
    let cancelled = false;
    setLoading(true);
    const range =
      periodMode === 'month'
        ? monthDateRange(month)
        : periodMode === 'year'
          ? yearDateRange(year)
          : undefined;
    Promise.all([
      api.getSummary(activeLedgerId, range).catch(() => null),
      api.getAASummary(activeLedgerId).catch(() => null),
      api
        .listTransactions(activeLedgerId, {
          pageSize: 8,
          ...(range ? { startDate: range.startDate, endDate: range.endDate } : {}),
        })
        .catch(() => ({ transactions: [], total: 0 })),
    ]).then(([sumRes, aaRes, txRes]) => {
      if (cancelled) return;
      setSummary(sumRes);
      setAASummary(aaRes);
      setRecentTxs(txRes.transactions);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [activeLedgerId, periodMode, month, year, revision]);

  const orderedTemplates = React.useMemo(
    () =>
      applyCustomOrder(
        templates,
        activeLedgerId ? templateOrder[activeLedgerId] : undefined,
      ),
    [templates, activeLedgerId, templateOrder],
  );

  const expenseCents = summary?.totalExpenseCents ?? 0;
  const incomeCents = summary?.totalIncomeCents ?? 0;
  const netCents = summary?.netCents ?? incomeCents - expenseCents;
  const pendingReimbCents = summary?.pendingReimbursements?.totalCents ?? 0;
  const pendingReimbCount = summary?.pendingReimbursements?.count ?? 0;
  const totalTxCount = summary?.transactionCount ?? recentTxs.length;

  const savingsRate = React.useMemo(() => {
    if (incomeCents <= 0) return 0;
    return Math.round((netCents * 100) / incomeCents);
  }, [incomeCents, netCents]);

  const totalReceivable = React.useMemo(() => {
    if (!aaSummary) return 0;
    if (typeof aaSummary.stats?.totalReceivableCents === 'number') {
      return aaSummary.stats.totalReceivableCents;
    }
    return aaSummary.members.reduce((acc, m) => acc + Math.max(0, getMemberNetCents(m)), 0);
  }, [aaSummary]);

  const totalPayable = React.useMemo(() => {
    if (!aaSummary) return 0;
    if (typeof aaSummary.stats?.totalPayableCents === 'number') {
      return aaSummary.stats.totalPayableCents;
    }
    return aaSummary.members.reduce((acc, m) => acc + Math.max(0, -getMemberNetCents(m)), 0);
  }, [aaSummary]);

  const expenseByCategory = React.useMemo(() => {
    const raw = summary?.byCategory ?? [];
    const items = raw
      .filter((row) => !row.type || row.type === 'expense')
      .map((row) => {
        const cents = row.totalCents ?? 0;
        const cat = categories.find((c) => c.id === row.categoryId);
        return {
          id: row.categoryId ?? '__uncat__',
          name: row.categoryName ?? cat?.name ?? t.common.none,
          cents,
          count: row.count ?? 0,
        };
      })
      .filter((x) => x.cents > 0)
      .sort((a, b) => b.cents - a.cents);
    const total = items.reduce((acc, x) => acc + x.cents, 0);
    const totalCount = items.reduce((acc, x) => acc + x.count, 0);
    return { items, total, totalCount };
  }, [summary, categories, t.common.none]);

  // Top 5 columns for hatched distribution chart
  const chartColumns = React.useMemo(() => {
    const slice = expenseByCategory.items.slice(0, 5);
    const total = expenseByCategory.total;
    return slice.map((item) => {
      const pct = total > 0 ? Math.round((item.cents * 1000) / total) / 10 : 0;
      return { ...item, pct };
    });
  }, [expenseByCategory]);

  const avgColPct = React.useMemo(() => {
    if (chartColumns.length === 0) return 0;
    const sum = chartColumns.reduce((acc, c) => acc + c.pct, 0);
    return Math.round((sum / chartColumns.length) * 10) / 10;
  }, [chartColumns]);

  const focusedCol =
    chartColumns.find((c) => c.id === hoveredColId) ?? chartColumns[0] ?? null;

  // Segments for leader-line mix bar (top 4 + "其他" if >4)
  const mixSegments = React.useMemo(() => {
    const all = expenseByCategory.items;
    const total = expenseByCategory.total;
    if (all.length === 0 || total <= 0) return [];
    const top = all.slice(0, 4);
    const rest = all.slice(4);
    const combined =
      rest.length > 0
        ? [
            ...top,
            {
              id: '__other__',
              name: t.common.more,
              cents: rest.reduce((acc, r) => acc + r.cents, 0),
              count: rest.reduce((acc, r) => acc + r.count, 0),
            },
          ]
        : top;

    return combined.map((item, idx) => {
      const pct = Math.round((item.cents * 1000) / total) / 10;
      return {
        ...item,
        pct,
        color: MONO_SEG_COLORS[idx % MONO_SEG_COLORS.length],
      };
    });
  }, [expenseByCategory, t.common.more]);

  const ringMembers = React.useMemo(() => {
    if (!aaSummary) return [];
    return aaSummary.members.map((m) => ({
      memberId: m.memberId,
      weight: Math.abs(getMemberNetCents(m)) || (m.totalPaidCents ?? 0) + (m.totalShareCents ?? 0),
    }));
  }, [aaSummary]);

  const catName = (id: string | null) =>
    id ? categories.find((c) => c.id === id)?.name ?? t.common.none : t.common.none;
  const accName = (id: string | null) =>
    id ? accounts.find((a) => a.id === id)?.name ?? '' : '';
  const memberName = (id: string) =>
    members.find((m) => m.id === id)?.displayName ??
    aaSummary?.members.find((m) => m.memberId === id)?.displayName ??
    id;

  const periodLabel =
    periodMode === 'all'
      ? t.dashboard.allPeriod
      : periodMode === 'year'
        ? formatYearLabel(year, locale)
        : formatMonthLabel(month, locale);

  const expenseKpiLabel =
    periodMode === 'year'
      ? t.period.yearExpense
      : periodMode === 'all'
        ? t.period.allExpense
        : t.dashboard.monthExpense;
  const incomeKpiLabel =
    periodMode === 'year'
      ? t.period.yearIncome
      : periodMode === 'all'
        ? t.period.allIncome
        : t.dashboard.monthIncome;
  const netKpiLabel =
    periodMode === 'year'
      ? t.period.yearNet
      : periodMode === 'all'
        ? t.period.allNet
        : t.dashboard.monthNet;

  const showCharts = subTab === 'all' || subTab === 'charts';
  const showAA = subTab === 'all' || subTab === 'aa';
  const showRecent = subTab === 'all' || subTab === 'recent';

  const subTabs: Array<{
    id: OverviewSubTab;
    label: string;
    icon: 'overview' | 'chart' | 'split' | 'list';
  }> = [
    { id: 'all', label: t.dashboard.subTabAll, icon: 'overview' },
    { id: 'charts', label: t.dashboard.subTabCharts, icon: 'chart' },
    { id: 'aa', label: t.dashboard.subTabAA, icon: 'split' },
    { id: 'recent', label: t.dashboard.subTabRecent, icon: 'list' },
  ];

  // Clamp average line position cleanly inside the 176px plot track so pill never clips top/bottom
  const clampedAvgPct = Math.min(88, Math.max(10, avgColPct));

  const periodModeOptions: Array<{ value: DashboardPeriodMode; label: string }> = [
    { value: 'month', label: t.period.month },
    { value: 'year', label: t.period.year },
    { value: 'all', label: t.period.all },
  ];

  return (
    <div className="space-y-5">
      {/* Editorial Section Header + Sub-tabs + Period Selector */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <DuotoneIcon name="overview" size={18} className="text-gray-12" />
            <h2 className="text-title font-semibold text-gray-12">{t.nav.overview}</h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Concentric Segmented Switcher: 月 | 年 | 全部 */}
            <SegmentedControl
              value={periodMode}
              onChange={setPeriodMode}
              layoutId="dashboard-period-mode"
              size="sm"
              options={periodModeOptions}
            />

            {periodMode !== 'all' ? (
              <div className="inline-flex items-center rounded-[8px] border border-gray-6 bg-card p-[3px]">
                <button
                  type="button"
                  onClick={() => {
                    if (periodMode === 'year') setYear(year - 1);
                    else setMonth(shiftMonth(month, -1));
                  }}
                  className="t-btn flex h-7 w-7 items-center justify-center rounded-[5px] text-gray-11 hover:bg-well hover:text-gray-12"
                  aria-label="Previous period"
                  data-testid="dashboard-period-prev"
                >
                  <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.6} />
                </button>
                <MonthYearPicker
                  mode={periodMode}
                  month={month}
                  year={year}
                  onSelectMonth={(nextMonth) => {
                    setMonth(nextMonth);
                    setPeriodMode('month');
                  }}
                  onSelectYear={(nextYear) => {
                    setYear(nextYear);
                    setPeriodMode('year');
                  }}
                  triggerLabel={
                    <TextSwap textKey={`${periodMode}-${month}-${year}-${locale}`}>
                      {periodLabel}
                    </TextSwap>
                  }
                  testId="dashboard-period-picker"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (periodMode === 'year') setYear(year + 1);
                    else setMonth(shiftMonth(month, 1));
                  }}
                  className="t-btn flex h-7 w-7 items-center justify-center rounded-[5px] text-gray-11 hover:bg-well hover:text-gray-12"
                  aria-label="Next period"
                  data-testid="dashboard-period-next"
                >
                  <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.6} />
                </button>
              </div>
            ) : (
              <span
                className="inline-flex h-8 items-center rounded-[8px] border border-gray-6 bg-card px-3 text-base font-medium text-gray-12"
                data-testid="dashboard-period-all-badge"
              >
                {t.dashboard.allPeriod}
              </span>
            )}

            <Button
              variant="secondary"
              size="md"
              onClick={() => navigate('ledger', 'transactions')}
              data-testid="dashboard-filter-btn"
            >
              <Filter className="h-3.5 w-3.5 text-gray-11" strokeWidth={1.5} />
              <span>{t.tx.filter}</span>
            </Button>
          </div>
        </div>

        {/* Horizontal Sub-tabs strip (overflow-y-hidden + inset underline, zero vertical scrollbar artifact) */}
        <div className="flex items-center gap-5 overflow-x-auto overflow-y-hidden border-b border-gray-6">
          {subTabs.map((tab) => {
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={cn(
                  'relative inline-flex shrink-0 items-center gap-1.5 pb-2.5 text-base font-medium transition-colors',
                  active ? 'text-gray-12' : 'text-gray-11 hover:text-gray-12',
                )}
              >
                <DuotoneIcon name={tab.icon} size={15} />
                <span>{tab.label}</span>
                {active && (
                  <span
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] rounded-full bg-gray-12"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {loading && !summary ? (
        <DashboardSkeleton />
      ) : (
        <>
          {/* 4 Editorial Dot-Grid KPI Cards with Tier-1 Kubai Corner Badges */}
          <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
            <div className="relative overflow-hidden rounded-[10px] border border-gray-6 bg-card p-4">
              <div className="kpi-dot-grid pointer-events-none absolute inset-0" />
              <div className="relative flex items-start justify-between gap-2">
                <span className="text-xs font-medium text-gray-11">{expenseKpiLabel}</span>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] border border-gray-6 bg-well">
                  <KubaiIcon name="expense" size={18} />
                </span>
              </div>
              <div className="relative mt-2">
                <AnimatedMoney
                  value={expenseCents > 0 ? `-${formatMoney(expenseCents)}` : formatMoney(0)}
                  className="text-title font-semibold text-gray-12"
                />
              </div>
              <div className="relative mt-2 text-xs text-gray-11 money-num">
                {formatTemplate(t.dashboard.txCountMeta, { count: expenseByCategory.totalCount })}
              </div>
            </div>

            <div className="relative overflow-hidden rounded-[10px] border border-gray-6 bg-card p-4">
              <div className="kpi-dot-grid pointer-events-none absolute inset-0" />
              <div className="relative flex items-start justify-between gap-2">
                <span className="text-xs font-medium text-gray-11">{incomeKpiLabel}</span>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] border border-gray-6 bg-well">
                  <KubaiIcon name="income" size={18} />
                </span>
              </div>
              <div className="relative mt-2">
                <AnimatedMoney
                  value={incomeCents > 0 ? formatMoney(incomeCents, { showSign: true }) : formatMoney(0)}
                  className="text-title font-semibold text-jade-11"
                />
              </div>
              <div className="relative mt-2 text-xs text-gray-11 money-num">
                {formatTemplate(t.dashboard.txCountMeta, { count: totalTxCount })}
              </div>
            </div>

            <div className="relative overflow-hidden rounded-[10px] border border-gray-6 bg-card p-4">
              <div className="kpi-dot-grid pointer-events-none absolute inset-0" />
              <div className="relative flex items-start justify-between gap-2">
                <span className="text-xs font-medium text-gray-11">{netKpiLabel}</span>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] border border-gray-6 bg-well">
              <KubaiIcon name="net" size={18} />
            </span>
          </div>
          <div className="relative mt-2">
            <AnimatedMoney
              value={netCents > 0 ? formatMoney(netCents, { showSign: true }) : formatMoney(netCents)}
              className={cn(
                'text-title font-semibold',
                netCents > 0 ? 'text-jade-11' : 'text-gray-12',
              )}
            />
          </div>
          <div className="relative mt-2 text-xs text-gray-11 money-num">
            {incomeCents > 0
              ? formatTemplate(t.dashboard.savingsRateMeta, { pct: savingsRate })
              : formatTemplate(t.dashboard.splitCountMeta, {
                  count: aaSummary?.stats?.splitTransactionCount ?? 0,
                })}
          </div>
        </div>

        <div className="relative overflow-hidden rounded-[10px] border border-gray-6 bg-card p-4">
          <div className="kpi-dot-grid pointer-events-none absolute inset-0" />
          <div className="relative flex items-start justify-between gap-2">
            <span className="text-xs font-medium text-gray-11">
              {t.dashboard.pendingReimbursement}
            </span>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] border border-gray-6 bg-well">
              <KubaiIcon name="reimbursement" size={18} />
            </span>
          </div>
          <div className="relative mt-2">
            <AnimatedMoney
              value={formatMoney(pendingReimbCents)}
              className={cn(
                'text-title font-semibold',
                pendingReimbCents > 0 ? 'text-amber-11' : 'text-gray-12',
              )}
            />
          </div>
          <div className="relative mt-2 text-xs text-gray-11 money-num">
            {formatTemplate(t.dashboard.pendingCountMeta, { count: pendingReimbCount })}
          </div>
        </div>
      </div>

      {/* 2-Column Signature Monochrome Charts */}
      {showCharts && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Chart 1: Hatched Column Category Distribution */}
          <Panel className="overflow-hidden rounded-[10px]" data-testid="chart-category-columns">
            <PanelHeader className="px-4 py-3">
              <div className="flex items-center gap-2">
                <DuotoneIcon name="chart" size={16} className="text-gray-12" />
                <span className="text-base font-semibold text-gray-12">
                  {t.dashboard.categoryDistribution}
                </span>
              </div>
              {focusedCol ? (
                <div className="flex items-center gap-2 text-xs money-num">
                  <span className="font-medium text-gray-12">{focusedCol.name}</span>
                  <span className="font-semibold text-gray-12">
                    {formatMoney(focusedCol.cents)}
                  </span>
                  <svg viewBox="0 0 28 14" className="h-3.5 w-7 text-gray-11" aria-hidden="true">
                    <path
                      d="M1 8H6L9 3L13 11L17 5L21 8H27"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
              ) : (
                <span className="money-num text-xs text-gray-11">{formatMoney(0)}</span>
              )}
            </PanelHeader>

            <PanelBody className="px-4 pb-4 pt-4">
              {loading ? (
                <div className="py-12 text-center text-xs text-gray-11">{t.common.loading}</div>
              ) : chartColumns.length === 0 ? (
                <div className="py-12 text-center text-xs text-gray-11">
                  {t.dashboard.noCategoryData}
                </div>
              ) : (
                <div className="space-y-2">
                  {/* Plot stage: Y-axis gutter (with docked average pill) + hatched columns */}
                  <div className="relative flex h-[176px] gap-2.5">
                    {/* Left Y-axis gutter with docked average pill (hides colliding ticks within ±12%) */}
                    <div className="relative w-12 shrink-0">
                      <div className="money-num flex h-full flex-col justify-between pr-1 text-right text-xs text-gray-10">
                        {[100, 75, 50, 25, 0].map((tick) => {
                          const showAvg = chartColumns.length > 1 && avgColPct > 0;
                          const collidesWithAvg = showAvg && Math.abs(tick - clampedAvgPct) <= 12;
                          return (
                            <span
                              key={tick}
                              className={cn(collidesWithAvg && 'invisible')}
                              aria-hidden={collidesWithAvg || undefined}
                            >
                              {tick}%
                            </span>
                          );
                        })}
                      </div>
                      {chartColumns.length > 1 && avgColPct > 0 && (
                        <span
                          className="money-num pointer-events-none absolute right-0 z-20 translate-y-1/2 rounded-full bg-gray-12 px-1.5 py-0.5 text-xs font-medium text-gray-1"
                          style={{ bottom: `${clampedAvgPct}%` }}
                          title={`${t.dashboard.avgLine} ${avgColPct}%`}
                        >
                          {avgColPct}%
                        </span>
                      )}
                    </div>

                    {/* Columns plot area */}
                    <div className="relative flex-1">
                      {/* Dashed average reference line strictly inside plot tracks */}
                      {chartColumns.length > 1 && avgColPct > 0 && (
                        <div
                          className="pointer-events-none absolute inset-x-0 z-10 border-t border-dashed border-gray-8"
                          style={{ bottom: `${clampedAvgPct}%` }}
                        />
                      )}

                      <div
                        className="grid h-full gap-2.5"
                        style={{
                          gridTemplateColumns: `repeat(${Math.max(4, chartColumns.length)}, minmax(0, 1fr))`,
                        }}
                      >
                        {chartColumns.map((col, idx) => {
                          const isActive = focusedCol?.id === col.id;
                          const fillHeight = Math.max(14, Math.min(100, col.pct));
                          const badgeInside = fillHeight >= 26;
                          return (
                            <div
                              key={col.id}
                              onMouseEnter={() => setHoveredColId(col.id)}
                              onMouseLeave={() => setHoveredColId(null)}
                              className="mx-auto h-full w-full max-w-[92px]"
                            >
                              <div className="chart-hatch-bg relative flex h-full w-full flex-col justify-end overflow-hidden rounded-[9px] border border-gray-5">
                                {!badgeInside && (
                                  <div className="flex justify-center pb-1">
                                    <span className="money-num rounded-[5px] border border-gray-6 bg-card/95 px-1.5 py-0.5 text-xs font-medium text-gray-12">
                                      {col.pct}%
                                    </span>
                                  </div>
                                )}
                                <div
                                  className="relative w-full rounded-t-[8px] transition-[height,opacity] duration-300"
                                  style={{
                                    height: `${fillHeight}%`,
                                    background:
                                      isActive || idx === 0
                                        ? isActive
                                          ? 'linear-gradient(180deg, var(--gray-12) 0%, var(--gray-7) 100%)'
                                          : 'linear-gradient(180deg, var(--gray-10) 0%, var(--gray-5) 100%)'
                                        : 'linear-gradient(180deg, var(--gray-6) 0%, var(--gray-3) 100%)',
                                  }}
                                >
                                  {badgeInside && (
                                    <div className="flex justify-center pt-1.5">
                                      <span
                                        className={cn(
                                          'money-num rounded-[5px] px-1.5 py-0.5 text-xs font-medium',
                                          isActive
                                            ? 'bg-gray-12 text-gray-1'
                                            : 'border border-gray-6 bg-card/95 text-gray-12',
                                        )}
                                      >
                                        {col.pct}%
                                      </span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Aligned bottom category labels row */}
                  <div className="flex gap-2.5">
                    <div className="w-12 shrink-0" />
                    <div
                      className="grid flex-1 gap-2.5"
                      style={{
                        gridTemplateColumns: `repeat(${Math.max(4, chartColumns.length)}, minmax(0, 1fr))`,
                      }}
                    >
                      {chartColumns.map((col) => {
                        const isActive = focusedCol?.id === col.id;
                        return (
                          <span
                            key={col.id}
                            className={cn(
                              'mx-auto max-w-[92px] truncate text-center text-xs',
                              isActive ? 'font-semibold text-gray-12' : 'text-gray-11',
                            )}
                          >
                            {col.name}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </PanelBody>
          </Panel>

          {/* Chart 2: Segmented Proportional Mix Bar with Hairline Leader Lines */}
          <Panel
            className="flex flex-col justify-between overflow-hidden rounded-[10px]"
            data-testid="chart-category-mix"
          >
            <PanelHeader className="px-4 py-3">
              <div className="flex items-center gap-2">
                <DuotoneIcon name="mix" size={16} className="text-gray-12" />
                <span className="text-base font-semibold text-gray-12">
                  {t.dashboard.categoryMix}
                </span>
              </div>
              <Badge variant="neutral">{periodLabel}</Badge>
            </PanelHeader>

            <PanelBody className="flex flex-1 flex-col justify-between gap-5 px-4 pb-4 pt-4">
              {loading ? (
                <div className="py-12 text-center text-xs text-gray-11">{t.common.loading}</div>
              ) : mixSegments.length === 0 ? (
                <div className="py-12 text-center text-xs text-gray-11">
                  {t.dashboard.noCategoryData}
                </div>
              ) : (
                <>
                  {/* Headline total */}
                  <div className="flex items-baseline gap-2.5">
                    <AnimatedMoney
                      value={formatMoney(expenseByCategory.total)}
                      className="text-title font-semibold text-gray-12"
                    />
                    <span className="money-num text-xs text-gray-11">
                      {formatTemplate(t.dashboard.txCountMeta, {
                        count: expenseByCategory.totalCount,
                      })}
                    </span>
                  </div>

                  {/* Proportional leader lines + Segmented rounded pill bar (anti-overlap for <8% segments) */}
                  <div className="space-y-1.5">
                    <div className="flex w-full gap-[2px]">
                      {mixSegments.map((seg) => (
                        <div
                          key={seg.id}
                          style={{ width: `${Math.max(3, seg.pct)}%` }}
                          className="min-w-0"
                        >
                          {seg.pct >= 8 ? (
                            <div className="flex flex-col items-start">
                              <div className="flex items-baseline gap-1 overflow-hidden whitespace-nowrap money-num">
                                <span className="text-base font-semibold text-gray-12">
                                  {seg.pct}%
                                </span>
                                <span className="text-xs text-gray-10">{seg.count}</span>
                              </div>
                              <div className="mt-1 h-7 w-[0.5px] bg-gray-6" />
                            </div>
                          ) : (
                            <div className="h-[46px]" />
                          )}
                        </div>
                      ))}
                    </div>

                    {/* Bolder segmented rounded monochrome pill bar with 2px crisp gaps */}
                    <div className="flex h-3.5 w-full gap-[2px]">
                      {mixSegments.map((seg) => (
                        <div
                          key={seg.id}
                          title={`${seg.name} ${seg.pct}% (${formatMoney(seg.cents)})`}
                          className="h-full rounded-full transition-opacity hover:opacity-80"
                          style={{
                            width: `${Math.max(3, seg.pct)}%`,
                            backgroundColor: seg.color,
                          }}
                        />
                      ))}
                    </div>
                  </div>

                  {/* Crisp bottom legend (includes ALL segments, even <8%) */}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-gray-6 pt-3">
                    {mixSegments.map((seg) => (
                      <div key={seg.id} className="flex items-center gap-1.5 text-xs">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: seg.color }}
                        />
                        <span className="text-gray-12">{seg.name}</span>
                        <span className="money-num text-gray-11">{seg.count}</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </PanelBody>
          </Panel>
        </div>
      )}

      {/* Bottom 2-Column Editorial Section (items-start prevents dead whitespace stretching) */}
      {(showCharts || showAA) && (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          {/* Left: Category Breakdown with 5-segment micro battery-bar meters */}
          {showCharts && (
            <Panel className="overflow-hidden rounded-[10px]" data-testid="category-battery-list">
              <PanelHeader className="px-4 py-3">
                <div className="flex items-center gap-2">
                  <DuotoneIcon name="list" size={16} className="text-gray-12" />
                  <span className="text-base font-semibold text-gray-12">
                    {t.dashboard.categoryBreakdown}
                  </span>
                </div>
                {expenseByCategory.items[0] && expenseByCategory.total > 0 && (
                  <Badge variant="neutral" className="money-num">
                    {expenseByCategory.items[0].name}{' '}
                    {Math.round(
                      (expenseByCategory.items[0].cents * 1000) / expenseByCategory.total,
                    ) / 10}
                    %
                  </Badge>
                )}
              </PanelHeader>

              {expenseByCategory.items.length === 0 ? (
                <PanelBody className="py-8 text-center text-xs text-gray-11">
                  {t.dashboard.noCategoryData}
                </PanelBody>
              ) : (
                <div className="divide-y divide-gray-6">
                  {expenseByCategory.items.slice(0, 6).map((item) => {
                    const pct =
                      expenseByCategory.total > 0
                        ? Math.round((item.cents * 1000) / expenseByCategory.total) / 10
                        : 0;
                    return (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-3 px-4 py-2.5"
                      >
                        <span className="min-w-0 flex-1 truncate text-base font-medium text-gray-12">
                          {item.name}
                        </span>
                        <span className="money-num w-8 text-right text-xs text-gray-11">
                          {item.count}
                        </span>
                        <span className="money-num w-24 text-right text-base font-semibold text-gray-12">
                          {formatMoney(item.cents)}
                        </span>
                        <FiveBarMeter pct={pct} />
                        <span className="money-num w-11 text-right text-xs font-medium text-gray-12">
                          {pct.toFixed(1)}%
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </Panel>
          )}

          {/* Right: AA Split & Members Hub + Quick Templates */}
          {showAA && (
            <Panel className="flex flex-col justify-between overflow-hidden rounded-[10px]">
              <PanelHeader className="px-4 py-3">
                <div className="flex items-center gap-2">
                  <DuotoneIcon name="split" size={16} className="text-gray-12" />
                  <span className="text-base font-semibold text-gray-12">
                    {t.dashboard.aaSummary}
                  </span>
                  {aaSummary && !aaSummary.balanced && (
                    <Badge variant="crimson">
                      <AlertTriangle className="h-3.5 w-3.5" strokeWidth={1.5} />
                      <span>{t.aa.imbalanced}</span>
                    </Badge>
                  )}
                </div>
                <Button variant="ghost" size="sm" onClick={() => navigate('aa', 'balances')}>
                  <span>{t.dashboard.goToAA}</span>
                  <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                </Button>
              </PanelHeader>

              <PanelBody className="flex-1 space-y-4 p-4">
                {aaSummary && (
                  <div className="flex flex-wrap items-center gap-5">
                    <AARadialRing
                      members={ringMembers}
                      pendingTransfers={aaSummary.simplifiedDebts.length}
                      centerLabel={
                        aaSummary.simplifiedDebts.length === 0
                          ? t.aa.allSettled
                          : t.aa.simplifiedDebts
                      }
                    />

                    <div className="min-w-[160px] flex-1 space-y-2.5">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <div className="text-xs text-gray-11">{t.aa.totalReceivable}</div>
                          <AnimatedMoney
                            value={formatMoney(totalReceivable, { showSign: totalReceivable > 0 })}
                            className="mt-0.5 text-base font-semibold text-jade-11"
                          />
                        </div>
                        <div>
                          <div className="text-xs text-gray-11">{t.aa.totalPayable}</div>
                          <AnimatedMoney
                            value={totalPayable > 0 ? `-${formatMoney(totalPayable)}` : formatMoney(0)}
                            className="mt-0.5 text-base font-semibold text-crimson-11"
                          />
                        </div>
                      </div>

                      {/* Clickable member pills -> opens 余额明细 */}
                      <div className="flex flex-wrap gap-1.5">
                        {aaSummary.members.slice(0, 4).map((mb) => {
                          const net = getMemberNetCents(mb);
                          const name = memberName(mb.memberId);
                          return (
                            <button
                              key={mb.memberId}
                              type="button"
                              onClick={() => openMemberTrace(mb.memberId)}
                              className="t-btn inline-flex items-center gap-1.5 rounded-[6px] border border-gray-6 bg-well px-2 py-1 text-xs hover:border-gray-8 hover:bg-gray-4"
                            >
                              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-card text-xs font-medium text-gray-12">
                                {getInitials(name)}
                              </span>
                              <span className="text-gray-12">{name}</span>
                              <span
                                className={cn(
                                  'money-num font-medium',
                                  net > 0
                                    ? 'text-jade-11'
                                    : net < 0
                                      ? 'text-crimson-11'
                                      : 'text-gray-11',
                                )}
                              >
                                {net > 0 ? formatMoney(net, { showSign: true }) : formatMoney(net)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {/* Quick Templates strip */}
                {orderedTemplates.length > 0 && (
                  <div className="border-t border-gray-6 pt-3 space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-gray-11">
                      <DuotoneIcon name="templates" size={14} />
                      <span>{t.dashboard.quickTemplates}</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {orderedTemplates.map((tpl) => (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => openTxEditor({ template: tpl })}
                          className="t-btn inline-flex items-center gap-1.5 rounded-[6px] border border-gray-6 bg-well px-2.5 py-1 text-xs font-medium text-gray-12 hover:border-gray-7 hover:bg-gray-4"
                        >
                          <Zap className="h-3.5 w-3.5 text-gray-11" strokeWidth={1.5} />
                          <span>{tpl.name}</span>
                          {tpl.amountCents != null && tpl.amountCents > 0 && (
                            <span className="money-num text-gray-11">
                              {formatMoney(tpl.amountCents)}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </PanelBody>
            </Panel>
          )}
        </div>
      )}

      {/* Recent Transactions with inline Print Receipt action */}
      {showRecent && (
        <Panel className="overflow-hidden rounded-[10px]">
          <PanelHeader className="px-4 py-3">
            <div className="flex items-center gap-2">
              <DuotoneIcon name="list" size={16} className="text-gray-12" />
              <span className="text-base font-semibold text-gray-12">
                {t.dashboard.recentTransactions}
              </span>
            </div>
            <Button variant="ghost" size="sm" onClick={() => navigate('ledger', 'transactions')}>
              <span>{t.dashboard.viewAll}</span>
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
            </Button>
          </PanelHeader>
          {recentTxs.length === 0 ? (
            <div className="p-6 text-center text-xs text-gray-11">{t.tx.noTransactions}</div>
          ) : (
            <div className="divide-y divide-gray-6">
              {recentTxs.map((tx) => {
                const isPositive = tx.type === 'income' || tx.type === 'refund';
                const isTransfer = tx.type === 'transfer';
                return (
                  <div
                    key={tx.id}
                    className="group flex items-center gap-2 px-4 py-2.5 transition-colors hover:bg-gray-2"
                  >
                    <button
                      type="button"
                      onClick={() => openTxEditor({ tx })}
                      className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-base font-medium text-gray-12">
                            {tx.note || (isTransfer ? t.tx.types.transfer : catName(tx.categoryId))}
                          </span>
                          {tx.isSplit && <Badge variant="strong">{t.tx.splitTag}</Badge>}
                          {tx.reimbursementStatus === 'pending' && (
                            <Badge variant="amber">{t.tx.reimbursementStatus.pending}</Badge>
                          )}
                          {tx.reimbursementStatus === 'reimbursed' && (
                            <Badge variant="jade">{t.tx.reimbursementStatus.reimbursed}</Badge>
                          )}
                          {((tx.attachments && tx.attachments.length > 0) ||
                            (tx.attachmentIds && tx.attachmentIds.length > 0)) && (
                            <Paperclip className="h-3.5 w-3.5 shrink-0 text-gray-11" strokeWidth={1.5} />
                          )}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-xs text-gray-11">
                          <span className="money-num">{formatShortDate(tx.occurredAt)}</span>
                          {!isTransfer && <span>{catName(tx.categoryId)}</span>}
                          {tx.accountId && <span>{accName(tx.accountId)}</span>}
                        </div>
                      </div>
                      <div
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
                      </div>
                    </button>

                    <Button
                      variant="ghost"
                      size="iconSm"
                      onClick={() => openReceiptModal(tx)}
                      title={t.tx.printReceipt}
                      aria-label={t.tx.printReceipt}
                      className="text-gray-10 hover:text-gray-12"
                      data-testid={`dashboard-print-receipt-${tx.id}`}
                    >
                      <Printer className="h-3.5 w-3.5" strokeWidth={1.5} />
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </Panel>
      )}
        </>
      )}
    </div>
  );
}
