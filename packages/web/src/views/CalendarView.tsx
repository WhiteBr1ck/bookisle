import * as React from 'react';
import { ChevronLeft, ChevronRight, Plus, Printer } from 'lucide-react';
import { api } from '../lib/api';
import {
  currentMonthISO,
  currentYearNumber,
  formatMoney,
  formatMonthLabel,
  formatShortMonthLabel,
  formatYearLabel,
  shiftMonth,
  todayISO,
} from '../lib/format';
import type {
  CalendarDayDTO,
  CalendarYearResponseDTO,
  TransactionDTO,
} from '../lib/types';
import { cn } from '../lib/utils';
import { formatTemplate, useT } from '../i18n';
import { useLedgerStore } from '../store/useLedgerStore';
import { useUiStore, type CalendarViewMode } from '../store/useUiStore';
import { Panel, PanelBody, PanelHeader } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { SegmentedControl } from '../components/ui/tabs';
import { MonthYearPicker } from '../components/ui/date-picker';
import { CalendarGridSkeleton } from '../components/ui/skeleton';
import { AnimatedMoney, TextSwap } from '../components/ui/transitions';

function buildMonthGrid(month: string): Array<string | null> {
  const [yStr, mStr] = month.split('-');
  const year = Number.parseInt(yStr, 10);
  const monthIdx = Number.parseInt(mStr, 10) - 1;
  const firstDay = new Date(year, monthIdx, 1);
  const startOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();

  const cells: Array<string | null> = [];
  for (let i = 0; i < startOffset; i += 1) cells.push(null);
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push(`${month}-${String(day).padStart(2, '0')}`);
  }
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

export function CalendarView() {
  const { t, locale } = useT();
  const activeLedgerId = useLedgerStore((s) => s.activeLedgerId);
  const categories = useLedgerStore((s) => s.categories);
  const revision = useLedgerStore((s) => s.revision);

  const openTxEditor = useUiStore((s) => s.openTxEditor);
  const openReceiptModal = useUiStore((s) => s.openReceiptModal);

  // Persisted calendar period & view mode across page navigation
  const viewMode = useUiStore((s) => s.calendarViewMode);
  const setViewMode = useUiStore((s) => s.setCalendarViewMode);
  const month = useUiStore((s) => s.selectedMonth);
  const setMonth = useUiStore((s) => s.setSelectedMonth);
  const year = useUiStore((s) => s.selectedYear);
  const setYear = useUiStore((s) => s.setSelectedYear);
  const selectedDate = useUiStore((s) => s.selectedCalendarDate);
  const setSelectedDate = useUiStore((s) => s.setSelectedCalendarDate);

  const [dayMap, setDayMap] = React.useState<Record<string, CalendarDayDTO>>({});
  const [dayTxMap, setDayTxMap] = React.useState<Record<string, TransactionDTO[]>>({});
  const [loadedMonthKey, setLoadedMonthKey] = React.useState<string>('');
  const [loadingMonth, setLoadingMonth] = React.useState(true);

  const [yearData, setYearData] = React.useState<CalendarYearResponseDTO | null>(null);
  const [loadingYear, setLoadingYear] = React.useState(false);

  // Fetch Month daily data when in Month mode
  React.useEffect(() => {
    if (!activeLedgerId || viewMode !== 'month') return;
    let cancelled = false;
    setLoadingMonth(true);
    api
      .getCalendar(activeLedgerId, month)
      .then((res) => {
        if (cancelled) return;
        const map: Record<string, CalendarDayDTO> = {};
        const txByDay: Record<string, TransactionDTO[]> = {};
        for (const d of res.days ?? []) {
          const key = d.date.slice(0, 10);
          map[key] = d;
          txByDay[key] = d.transactions ?? [];
        }
        setDayMap(map);
        setDayTxMap(txByDay);
        setLoadedMonthKey(`${activeLedgerId}:${month}`);
        setLoadingMonth(false);
      })
      .catch(() => {
        if (!cancelled) setLoadingMonth(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeLedgerId, month, viewMode, revision]);

  // Fetch Year 12-month data when in Year mode
  React.useEffect(() => {
    if (!activeLedgerId || viewMode !== 'year') return;
    let cancelled = false;
    setLoadingYear(true);
    api
      .getCalendarYear(activeLedgerId, year)
      .then((res) => {
        if (!cancelled) {
          setYearData(res);
          setLoadingYear(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoadingYear(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeLedgerId, year, viewMode, revision]);

  const cells = React.useMemo(() => buildMonthGrid(month), [month]);
  const monthExpense = Object.values(dayMap).reduce((acc, d) => acc + (d.expenseCents || 0), 0);
  const monthIncome = Object.values(dayMap).reduce((acc, d) => acc + (d.incomeCents || 0), 0);

  const selectedDayInfo = dayMap[selectedDate];
  const selectedDayTxs = dayTxMap[selectedDate] ?? [];

  const maxYearActivity = React.useMemo(() => {
    if (!yearData?.months) return 0;
    return yearData.months.reduce(
      (max, item) => Math.max(max, item.expenseCents + item.incomeCents),
      0,
    );
  }, [yearData]);

  const catName = (id: string | null) =>
    id ? categories.find((c) => c.id === id)?.name ?? t.common.none : t.common.none;

  const viewOptions: Array<{ value: CalendarViewMode; label: string }> = [
    { value: 'month', label: t.period.month },
    { value: 'year', label: t.period.year },
  ];

  const realMonth = currentMonthISO();
  const realYear = currentYearNumber();
  const showMonthSkeleton = loadingMonth && loadedMonthKey !== `${activeLedgerId}:${month}`;
  const showYearSkeleton = loadingYear && (!yearData || yearData.year !== String(year));

  return (
    <div className="space-y-4">
      {/* Period mode switcher + MonthYearPicker + totals */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            value={viewMode}
            onChange={setViewMode}
            layoutId="calendar-view-mode"
            size="sm"
            options={viewOptions}
          />

          <div className="inline-flex items-center rounded-[8px] border border-gray-6 bg-well p-[3px]">
            <button
              type="button"
              onClick={() => {
                if (viewMode === 'year') setYear(year - 1);
                else setMonth(shiftMonth(month, -1));
              }}
              className="t-btn flex h-7 w-7 items-center justify-center rounded-[5px] text-gray-11 hover:bg-card hover:text-gray-12"
              aria-label="Prev period"
              data-testid="calendar-period-prev"
            >
              <ChevronLeft className="h-4 w-4" strokeWidth={1.6} />
            </button>
            <MonthYearPicker
              mode={viewMode}
              month={month}
              year={year}
              onSelectMonth={(nextMonth) => {
                setMonth(nextMonth);
                setViewMode('month');
              }}
              onSelectYear={(nextYear) => {
                setYear(nextYear);
                setViewMode('year');
              }}
              className="min-w-[104px] hover:bg-card"
              triggerLabel={
                <TextSwap textKey={`${viewMode}-${month}-${year}-${locale}`}>
                  {viewMode === 'year'
                    ? formatYearLabel(year, locale)
                    : formatMonthLabel(month, locale)}
                </TextSwap>
              }
              testId="calendar-period-picker"
            />
            <button
              type="button"
              onClick={() => {
                if (viewMode === 'year') setYear(year + 1);
                else setMonth(shiftMonth(month, 1));
              }}
              className="t-btn flex h-7 w-7 items-center justify-center rounded-[5px] text-gray-11 hover:bg-card hover:text-gray-12"
              aria-label="Next period"
              data-testid="calendar-period-next"
            >
              <ChevronRight className="h-4 w-4" strokeWidth={1.6} />
            </button>
          </div>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              if (viewMode === 'year') {
                setYear(realYear);
              } else {
                setMonth(realMonth);
                setSelectedDate(todayISO());
              }
            }}
            data-testid="calendar-today-btn"
          >
            {viewMode === 'year' ? t.period.backToThisYear : t.common.today}
          </Button>
        </div>

        {/* Period Totals */}
        <div className="flex flex-wrap items-center gap-4 text-xs money-num">
          {viewMode === 'month' ? (
            <>
              <span className="text-gray-11">
                {t.calendar.dayExpense}{' '}
                <AnimatedMoney
                  value={monthExpense > 0 ? `-${formatMoney(monthExpense)}` : formatMoney(0)}
                  className="font-semibold text-gray-12"
                />
              </span>
              <span className="text-gray-11">
                {t.calendar.dayIncome}{' '}
                <AnimatedMoney
                  value={
                    monthIncome > 0 ? formatMoney(monthIncome, { showSign: true }) : formatMoney(0)
                  }
                  className="font-semibold text-jade-11"
                />
              </span>
            </>
          ) : (
            <>
              <span className="text-gray-11">
                {t.calendar.dayExpense}{' '}
                <AnimatedMoney
                  value={
                    (yearData?.totalExpenseCents ?? 0) > 0
                      ? `-${formatMoney(yearData?.totalExpenseCents ?? 0)}`
                      : formatMoney(0)
                  }
                  className="font-semibold text-gray-12"
                />
              </span>
              <span className="text-gray-11">
                {t.calendar.dayIncome}{' '}
                <AnimatedMoney
                  value={
                    (yearData?.totalIncomeCents ?? 0) > 0
                      ? formatMoney(yearData?.totalIncomeCents ?? 0, { showSign: true })
                      : formatMoney(0)
                  }
                  className="font-semibold text-jade-11"
                />
              </span>
              <span className="text-gray-11">
                {t.period.yearNetLabel}{' '}
                <AnimatedMoney
                  value={
                    (yearData?.totalNetCents ?? 0) > 0
                      ? formatMoney(yearData?.totalNetCents ?? 0, { showSign: true })
                      : formatMoney(yearData?.totalNetCents ?? 0)
                  }
                  className={cn(
                    'font-semibold',
                    (yearData?.totalNetCents ?? 0) > 0 ? 'text-jade-11' : 'text-gray-12',
                  )}
                />
              </span>
              <Badge variant="neutral">
                {formatTemplate(t.period.yearCount, { count: yearData?.totalCount ?? 0 })}
              </Badge>
            </>
          )}
        </div>
      </div>

      {/* YEAR VIEW: 12-Month Grid */}
      {viewMode === 'year' ? (
        showYearSkeleton ? (
          <CalendarGridSkeleton mode="year" />
        ) : (
          <div className="space-y-3" data-testid="calendar-year-grid">
            <div className="flex items-center justify-between text-xs text-gray-11">
              <span>{t.period.yearSummary}</span>
              <span>{t.period.clickMonthHint}</span>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {(yearData?.months ?? []).map((item) => {
                const activity = item.expenseCents + item.incomeCents;
                const activityPct =
                  maxYearActivity > 0 && activity > 0
                    ? Math.max(8, Math.round((activity * 100) / maxYearActivity))
                    : 0;
                const isSelectedMonth = item.month === month;
                const isCurrentRealMonth = item.month === realMonth;

                return (
                  <button
                    key={item.month}
                    type="button"
                    onClick={() => {
                      setMonth(item.month);
                      setViewMode('month');
                    }}
                    className={cn(
                      't-btn flex flex-col justify-between gap-2.5 rounded-[10px] border bg-card p-3.5 text-left transition-colors hover:border-gray-8 hover:bg-gray-2 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-gray-8',
                      isSelectedMonth
                        ? 'border-gray-8 bg-well/60'
                        : 'border-gray-6',
                    )}
                    data-testid={`cal-year-month-${item.month}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5">
                        <span className="money-num text-base font-semibold text-gray-12">
                          {formatShortMonthLabel(item.monthIndex, locale)}
                        </span>
                        {isCurrentRealMonth && (
                          <span className="h-1.5 w-1.5 rounded-full bg-gray-12" />
                        )}
                      </span>
                      <span className="money-num text-xs text-gray-11">
                        {item.count > 0
                          ? formatTemplate(t.period.yearCount, { count: item.count })
                          : t.common.none}
                      </span>
                    </div>

                    {/* Relative monochrome activity meter */}
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-4">
                      {activityPct > 0 && (
                        <div
                          className="h-full rounded-full bg-gray-12 transition-[width] duration-300"
                          style={{ width: `${activityPct}%` }}
                        />
                      )}
                    </div>

                    <div className="money-num space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-gray-11">{t.calendar.dayExpense}</span>
                        <span className="font-medium text-gray-12">
                          {item.expenseCents > 0
                            ? `-${formatMoney(item.expenseCents)}`
                            : formatMoney(0)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-gray-11">{t.calendar.dayIncome}</span>
                        <span
                          className={cn(
                            'font-medium',
                            item.incomeCents > 0 ? 'text-jade-11' : 'text-gray-11',
                          )}
                        >
                          {item.incomeCents > 0
                            ? formatMoney(item.incomeCents, { showSign: true })
                            : formatMoney(0)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 border-t border-gray-6 pt-1">
                        <span className="text-gray-11">{t.period.yearNetLabel}</span>
                        <span
                          className={cn(
                            'font-semibold',
                            item.netCents > 0 ? 'text-jade-11' : 'text-gray-12',
                          )}
                        >
                          {item.netCents > 0
                            ? formatMoney(item.netCents, { showSign: true })
                            : formatMoney(item.netCents)}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )
      ) : showMonthSkeleton ? (
        <CalendarGridSkeleton mode="month" />
      ) : (
        /* MONTH VIEW: 7-column daily calendar + selected day details */
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-3">
          <Panel className="overflow-hidden xl:col-span-2">
            <div className="grid grid-cols-7 border-b border-gray-6 bg-rail">
              {t.calendar.weekdays.map((wd) => (
                <div key={wd} className="py-2 text-center text-xs font-medium text-gray-11">
                  {wd}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7">
              {cells.map((dateStr, idx) => {
                if (!dateStr) {
                  return (
                    <div
                      key={`empty-${idx}`}
                      className="min-h-[68px] border-b border-r border-gray-6 bg-gray-2/50 [&:nth-child(7n)]:border-r-0 [&:nth-last-child(-n+7)]:border-b-0"
                    />
                  );
                }
                const dayNum = Number.parseInt(dateStr.slice(8, 10), 10);
                const info = dayMap[dateStr];
                const isSelected = dateStr === selectedDate;
                const isToday = dateStr === todayISO();

                return (
                  <button
                    key={dateStr}
                    type="button"
                    onClick={() => setSelectedDate(dateStr)}
                    className={cn(
                      'flex min-h-[68px] flex-col justify-between border-b border-r border-gray-6 p-1.5 text-left transition-colors hover:bg-gray-2 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-gray-8 [&:nth-child(7n)]:border-r-0 [&:nth-last-child(-n+7)]:border-b-0',
                      isSelected && 'bg-well',
                    )}
                    data-testid={`cal-day-${dateStr}`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={cn(
                          'money-num inline-flex h-5 w-5 items-center justify-center rounded-[4px] text-xs font-medium',
                          isToday
                            ? 'bg-gray-12 text-gray-1'
                            : isSelected
                              ? 'font-semibold text-gray-12'
                              : 'text-gray-12',
                        )}
                      >
                        {dayNum}
                      </span>
                      {info && info.count > 0 && (
                        <span className="money-num text-xs text-gray-11">{info.count}</span>
                      )}
                    </div>

                    <div className="money-num space-y-0.5 text-right text-xs">
                      {info && info.expenseCents > 0 && (
                        <div className="truncate font-medium text-gray-12">
                          -{formatMoney(info.expenseCents)}
                        </div>
                      )}
                      {info && info.incomeCents > 0 && (
                        <div className="truncate font-medium text-jade-11">
                          +{formatMoney(info.incomeCents)}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </Panel>

          {/* Selected day detail panel */}
          <Panel className="flex flex-col">
            <PanelHeader>
              <div className="flex items-center gap-2">
                <span className="money-num text-base font-semibold text-gray-12">
                  {selectedDate}
                </span>
                {selectedDayInfo && selectedDayInfo.count > 0 && (
                  <Badge variant="neutral">
                    {formatTemplate(t.calendar.dayCount, { count: selectedDayInfo.count })}
                  </Badge>
                )}
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => openTxEditor({ defaultDate: selectedDate })}
                data-testid="cal-add-for-day"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.6} />
                {t.calendar.addForDate}
              </Button>
            </PanelHeader>

            <div className="flex-1 divide-y divide-gray-6">
              {selectedDayTxs.length === 0 ? (
                <PanelBody className="py-8 text-center text-xs text-gray-11">
                  {t.calendar.noDayTransactions}
                </PanelBody>
              ) : (
                selectedDayTxs.map((tx) => {
                  const isPositive = tx.type === 'income' || tx.type === 'refund';
                  const isTransfer = tx.type === 'transfer';
                  return (
                    <div
                      key={tx.id}
                      className="flex items-center gap-1.5 px-4 py-2.5 transition-colors hover:bg-gray-2"
                    >
                      <button
                        type="button"
                        onClick={() => openTxEditor({ tx })}
                        className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-base font-medium text-gray-12">
                              {tx.note || catName(tx.categoryId)}
                            </span>
                            {tx.isSplit && <Badge variant="strong">{t.tx.splitTag}</Badge>}
                          </div>
                          <div className="text-xs text-gray-11">{catName(tx.categoryId)}</div>
                        </div>
                        <span
                          className={cn(
                            'money-num shrink-0 text-base font-semibold',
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
                        data-testid={`cal-print-receipt-${tx.id}`}
                      >
                        <Printer className="h-3.5 w-3.5" strokeWidth={1.5} />
                      </Button>
                    </div>
                  );
                })
              )}
            </div>
          </Panel>
        </div>
      )}
    </div>
  );
}
