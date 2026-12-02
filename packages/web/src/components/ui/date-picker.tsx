import * as React from 'react';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, X } from 'lucide-react';
import {
  currentMonthISO,
  currentYearNumber,
  formatShortMonthLabel,
  todayISO,
} from '../../lib/format';
import { cn } from '../../lib/utils';
import { useT } from '../../i18n';
import { Popover, PopoverContent, PopoverTrigger } from './popover';
import { Calendar } from './calendar';

function parseISODate(iso: string | undefined): Date | undefined {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return undefined;
  const [y, m, d] = iso.split('-').map((n) => Number.parseInt(n, 10));
  const date = new Date(y, m - 1, d);
  if (Number.isNaN(date.getTime())) return undefined;
  return date;
}

function formatLocalISO(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export interface DatePickerProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  clearable?: boolean;
  size?: 'sm' | 'md';
  align?: 'start' | 'center' | 'end';
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
  'data-testid'?: string;
}

/**
 * Monochrome shadcn/ui DatePicker (Popover + react-day-picker Calendar).
 * Replaces native <input type="date"> across all views & modals.
 */
export function DatePicker({
  value,
  onChange,
  placeholder,
  clearable = false,
  size = 'md',
  align = 'start',
  disabled = false,
  className,
  'aria-label': ariaLabel,
  'data-testid': testId,
}: DatePickerProps) {
  const { t } = useT();
  const [open, setOpen] = React.useState(false);

  const selectedDate = React.useMemo(() => parseISODate(value), [value]);
  const [displayMonth, setDisplayMonth] = React.useState<Date>(
    () => selectedDate ?? new Date(),
  );

  React.useEffect(() => {
    if (selectedDate) {
      setDisplayMonth(selectedDate);
    }
  }, [selectedDate]);

  const handleSelect = (day: Date | undefined) => {
    if (!day) {
      if (clearable) onChange('');
      setOpen(false);
      return;
    }
    onChange(formatLocalISO(day));
    setOpen(false);
  };

  const handlePickToday = () => {
    const today = todayISO();
    onChange(today);
    setDisplayMonth(new Date());
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label={ariaLabel ?? placeholder ?? t.period.pickDate}
          data-testid={testId}
          className={cn(
            't-btn money-num inline-flex items-center justify-between gap-1.5 rounded-[7px] border border-gray-6 bg-card text-left transition-colors hover:border-gray-7 hover:bg-gray-2 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-gray-8 disabled:pointer-events-none disabled:opacity-45',
            size === 'sm' ? 'h-7 px-2 text-xs' : 'h-8 w-full px-2.5 text-base',
            value ? 'text-gray-12' : 'text-gray-10',
            className,
          )}
        >
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            <CalendarIcon className="h-3.5 w-3.5 shrink-0 text-gray-10" strokeWidth={1.5} />
            <span className="truncate">{value || placeholder || t.period.pickDate}</span>
          </span>
          {clearable && value && (
            <span
              role="button"
              tabIndex={-1}
              aria-label={t.period.clearDate}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onChange('');
              }}
              className="rounded-[4px] p-0.5 text-gray-10 hover:bg-gray-4 hover:text-gray-12"
            >
              <X className="h-3 w-3" strokeWidth={1.6} />
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align={align} className="w-auto p-0">
        <Calendar
          mode="single"
          selected={selectedDate}
          month={displayMonth}
          onMonthChange={setDisplayMonth}
          onSelect={handleSelect}
        />
        <div className="flex items-center justify-between border-t border-gray-6 px-2.5 py-2">
          <button
            type="button"
            onClick={handlePickToday}
            className="t-btn rounded-[5px] px-2 py-1 text-xs font-medium text-gray-12 hover:bg-well"
            data-testid="datepicker-today-btn"
          >
            {t.common.today}
          </button>
          {clearable && value && (
            <button
              type="button"
              onClick={() => {
                onChange('');
                setOpen(false);
              }}
              className="t-btn rounded-[5px] px-2 py-1 text-xs text-gray-11 hover:bg-well hover:text-gray-12"
            >
              {t.period.clearDate}
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export interface MonthYearPickerProps {
  mode: 'month' | 'year';
  month: string; // YYYY-MM
  year: number;
  onSelectMonth: (month: string) => void;
  onSelectYear: (year: number) => void;
  triggerLabel: React.ReactNode;
  className?: string;
  testId?: string;
}

/**
 * Monochrome Month / Year Popover Picker for Dashboard & Calendar period bars.
 * - Month mode: year < YYYY > switcher + 12-month grid + "回到本月" shortcut.
 * - Year mode: 12-year decade grid + "回到今年" shortcut.
 */
export function MonthYearPicker({
  mode,
  month,
  year,
  onSelectMonth,
  onSelectYear,
  triggerLabel,
  className,
  testId,
}: MonthYearPickerProps) {
  const { t, locale } = useT();
  const [open, setOpen] = React.useState(false);

  const selectedMonthYear = Number.parseInt(month.slice(0, 4), 10) || currentYearNumber();
  const selectedMonthNum = Number.parseInt(month.slice(5, 7), 10) || 1;

  const [panelYear, setPanelYear] = React.useState(selectedMonthYear);
  const [decadeStart, setDecadeStart] = React.useState(() => Math.floor(year / 12) * 12);

  React.useEffect(() => {
    if (open) {
      setPanelYear(Number.parseInt(month.slice(0, 4), 10) || year);
      setDecadeStart(year - 5);
    }
  }, [open, month, year]);

  const realMonth = currentMonthISO();
  const realYear = currentYearNumber();
  const realYearNum = Number.parseInt(realMonth.slice(0, 4), 10);
  const realMonthNum = Number.parseInt(realMonth.slice(5, 7), 10);

  const yearGrid = React.useMemo(
    () => Array.from({ length: 12 }, (_, idx) => decadeStart + idx),
    [decadeStart],
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            't-btn money-num inline-flex min-w-[96px] items-center justify-center rounded-[5px] px-2 py-1 text-center text-base font-medium text-gray-12 hover:bg-well focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-gray-8',
            className,
          )}
          data-testid={testId}
        >
          {triggerLabel}
        </button>
      </PopoverTrigger>
      <PopoverContent align="center" className="w-[244px] p-2.5" data-testid="month-year-popover">
        {mode === 'month' ? (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setPanelYear((y) => y - 1)}
                className="t-btn inline-flex h-7 w-7 items-center justify-center rounded-[6px] border border-gray-6 bg-card text-gray-11 hover:bg-well hover:text-gray-12"
                aria-label="Prev year"
              >
                <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.6} />
              </button>
              <span className="money-num text-base font-semibold text-gray-12">
                {locale === 'zh-CN' ? `${panelYear}年` : panelYear}
              </span>
              <button
                type="button"
                onClick={() => setPanelYear((y) => y + 1)}
                className="t-btn inline-flex h-7 w-7 items-center justify-center rounded-[6px] border border-gray-6 bg-card text-gray-11 hover:bg-well hover:text-gray-12"
                aria-label="Next year"
              >
                <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.6} />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => {
                const isoMonth = `${panelYear}-${String(m).padStart(2, '0')}`;
                const isSelected = panelYear === selectedMonthYear && m === selectedMonthNum;
                const isCurrent = panelYear === realYearNum && m === realMonthNum;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      onSelectMonth(isoMonth);
                      setOpen(false);
                    }}
                    className={cn(
                      't-btn money-num h-8 rounded-[6px] border text-xs font-medium',
                      isSelected
                        ? 'border-gray-12 bg-gray-12 text-gray-1 font-semibold'
                        : isCurrent
                          ? 'border-gray-8 bg-card text-gray-12 font-semibold hover:bg-well'
                          : 'border-transparent bg-card text-gray-12 hover:bg-well',
                    )}
                    data-testid={`picker-month-${isoMonth}`}
                  >
                    {formatShortMonthLabel(m, locale)}
                  </button>
                );
              })}
            </div>

            <div className="flex justify-center border-t border-gray-6 pt-2">
              <button
                type="button"
                onClick={() => {
                  onSelectMonth(realMonth);
                  setOpen(false);
                }}
                className="t-btn rounded-[5px] px-2.5 py-1 text-xs font-medium text-gray-12 hover:bg-well"
                data-testid="picker-back-this-month"
              >
                {t.period.backToThisMonth}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setDecadeStart((y) => y - 12)}
                className="t-btn inline-flex h-7 w-7 items-center justify-center rounded-[6px] border border-gray-6 bg-card text-gray-11 hover:bg-well hover:text-gray-12"
                aria-label="Prev range"
              >
                <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.6} />
              </button>
              <span className="money-num text-base font-semibold text-gray-12">
                {yearGrid[0]} - {yearGrid[yearGrid.length - 1]}
              </span>
              <button
                type="button"
                onClick={() => setDecadeStart((y) => y + 12)}
                className="t-btn inline-flex h-7 w-7 items-center justify-center rounded-[6px] border border-gray-6 bg-card text-gray-11 hover:bg-well hover:text-gray-12"
                aria-label="Next range"
              >
                <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.6} />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {yearGrid.map((y) => {
                const isSelected = y === year;
                const isCurrent = y === realYear;
                return (
                  <button
                    key={y}
                    type="button"
                    onClick={() => {
                      onSelectYear(y);
                      setOpen(false);
                    }}
                    className={cn(
                      't-btn money-num h-8 rounded-[6px] border text-xs font-medium',
                      isSelected
                        ? 'border-gray-12 bg-gray-12 text-gray-1 font-semibold'
                        : isCurrent
                          ? 'border-gray-8 bg-card text-gray-12 font-semibold hover:bg-well'
                          : 'border-transparent bg-card text-gray-12 hover:bg-well',
                    )}
                    data-testid={`picker-year-${y}`}
                  >
                    {y}
                  </button>
                );
              })}
            </div>

            <div className="flex justify-center border-t border-gray-6 pt-2">
              <button
                type="button"
                onClick={() => {
                  onSelectYear(realYear);
                  setOpen(false);
                }}
                className="t-btn rounded-[5px] px-2.5 py-1 text-xs font-medium text-gray-12 hover:bg-well"
                data-testid="picker-back-this-year"
              >
                {t.period.backToThisYear}
              </button>
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
