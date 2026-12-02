import * as React from 'react';
import { DayPicker } from 'react-day-picker';
import { enUS as rdpEnUS, zhCN as rdpZhCN } from 'react-day-picker/locale';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react';
import { cn } from '../../lib/utils';
import { useT } from '../../i18n';

export type CalendarProps = React.ComponentProps<typeof DayPicker>;

/**
 * shadcn/ui Nova Calendar powered by react-day-picker.
 * Styled 100% with pure monochrome Radix gray tokens, 0.5px borders,
 * concentric radii, tabular-nums, and zh-CN / en-US localization.
 */
export function Calendar({
  className,
  classNames,
  showOutsideDays = true,
  ...props
}: CalendarProps) {
  const { locale } = useT();
  const rdpLocale = locale === 'zh-CN' ? rdpZhCN : rdpEnUS;

  return (
    <DayPicker
      locale={rdpLocale}
      weekStartsOn={1}
      showOutsideDays={showOutsideDays}
      className={cn('p-2.5 text-base text-gray-12 select-none', className)}
      classNames={{
        root: 'w-fit',
        months: 'relative flex flex-col gap-3',
        month: 'flex flex-col gap-2.5',
        month_caption: 'relative flex h-7 items-center justify-center px-8',
        caption_label: 'money-num text-base font-semibold text-gray-12',
        nav: 'pointer-events-none absolute inset-x-0 top-0 z-10 flex h-7 items-center justify-between',
        button_previous:
          't-btn pointer-events-auto inline-flex h-7 w-7 items-center justify-center rounded-[6px] border border-gray-6 bg-card text-gray-11 hover:bg-well hover:text-gray-12 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-gray-8',
        button_next:
          't-btn pointer-events-auto inline-flex h-7 w-7 items-center justify-center rounded-[6px] border border-gray-6 bg-card text-gray-11 hover:bg-well hover:text-gray-12 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-gray-8',
        month_grid: 'w-full border-collapse',
        weekdays: 'flex',
        weekday: 'w-8 py-1 text-center text-xs font-medium text-gray-10',
        weeks: 'flex flex-col gap-0.5',
        week: 'flex w-full',
        day: 'relative h-8 w-8 p-0 text-center text-xs',
        day_button:
          't-btn money-num inline-flex h-8 w-8 items-center justify-center rounded-[6px] text-xs font-medium text-gray-12 hover:bg-well focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-gray-8',
        selected:
          '[&>button]:bg-gray-12 [&>button]:text-gray-1 [&>button]:font-semibold [&>button]:hover:bg-gray-12',
        today: '[&>button]:border [&>button]:border-gray-8 [&>button]:font-semibold',
        outside: '[&>button]:text-gray-9 [&>button]:opacity-55',
        disabled: '[&>button]:pointer-events-none [&>button]:opacity-35',
        hidden: 'invisible',
        ...classNames,
      }}
      components={{
        Chevron: ({ orientation, className: iconClassName }) => {
          if (orientation === 'left') {
            return <ChevronLeft className={cn('h-3.5 w-3.5', iconClassName)} strokeWidth={1.6} />;
          }
          if (orientation === 'right') {
            return <ChevronRight className={cn('h-3.5 w-3.5', iconClassName)} strokeWidth={1.6} />;
          }
          if (orientation === 'up') {
            return <ChevronUp className={cn('h-3.5 w-3.5', iconClassName)} strokeWidth={1.6} />;
          }
          return <ChevronDown className={cn('h-3.5 w-3.5', iconClassName)} strokeWidth={1.6} />;
        },
      }}
      {...props}
    />
  );
}
