import * as React from 'react';
import { cn } from '../../lib/utils';

export function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden="true"
      className={cn('t-skeleton rounded-[6px]', className)}
      {...props}
    />
  );
}

/**
 * Full-app boot shell skeleton (rail + sidebar + header + KPI & chart cards)
 * Eliminates blank screen flashes during initial auth/ledger boot.
 */
export function AppBootSkeleton() {
  return (
    <div
      className="flex h-dvh w-screen overflow-hidden bg-canvas"
      aria-busy="true"
      data-testid="app-boot-skeleton"
    >
      {/* Desktop Rail Skeleton */}
      <aside className="hidden w-[56px] shrink-0 flex-col items-center justify-between border-r border-gray-6 bg-card py-2.5 md:flex">
        <div className="flex flex-col items-center gap-3">
          <Skeleton className="h-8 w-8 rounded-[8px]" />
          <div className="flex flex-col gap-2">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-9 w-9 rounded-[9px]" />
            ))}
          </div>
        </div>
        <div className="flex flex-col items-center gap-2">
          <Skeleton className="h-7 w-7 rounded-[7px]" />
          <Skeleton className="h-7 w-7 rounded-[7px]" />
          <Skeleton className="h-8 w-8 rounded-full" />
        </div>
      </aside>

      {/* Desktop Secondary Sidebar Skeleton */}
      <aside className="hidden w-[208px] shrink-0 flex-col justify-between border-r border-gray-6 bg-card md:flex">
        <div>
          <div className="space-y-2 border-b border-gray-6 p-3">
            <Skeleton className="h-8 w-full rounded-[7px]" />
            <Skeleton className="h-7 w-full rounded-[6px]" />
          </div>
          <div className="space-y-2 p-2.5">
            <Skeleton className="ml-2 h-3.5 w-12" />
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-8 w-full rounded-[7px]" />
            ))}
          </div>
        </div>
        <div className="p-2.5">
          <div className="space-y-2.5 rounded-[8px] border border-gray-6 bg-well/70 p-2.5">
            <div className="flex items-center justify-between">
              <div className="flex -space-x-1.5">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-6 w-6 rounded-full" />
                ))}
              </div>
              <Skeleton className="h-3.5 w-12" />
            </div>
            <Skeleton className="h-1.5 w-full rounded-full" />
            <Skeleton className="h-7 w-full rounded-[6px]" />
          </div>
        </div>
      </aside>

      {/* Main Column Skeleton */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center justify-between gap-4 border-b border-gray-6 bg-card px-4 md:h-14 md:px-5">
          <Skeleton className="h-4 w-44" />
          <Skeleton className="hidden h-8 w-72 rounded-[8px] lg:block" />
          <div className="flex items-center gap-2">
            <Skeleton className="h-8 w-24 rounded-[7px]" />
            <Skeleton className="hidden h-8 w-20 rounded-[7px] sm:block" />
          </div>
        </header>
        <main className="flex-1 overflow-y-auto px-3 py-4 md:px-6 md:py-5">
          <DashboardSkeleton />
        </main>
      </div>
    </div>
  );
}

/**
 * Dashboard layout-matched skeleton: 4 dot-grid KPI cards + 2 chart cards + 2 bottom cards
 */
export function DashboardSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" data-testid="dashboard-skeleton">
      {/* 4 KPI cards */}
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="relative overflow-hidden rounded-[10px] border border-gray-6 bg-card p-4"
          >
            <div className="kpi-dot-grid pointer-events-none absolute inset-0" />
            <div className="relative flex items-start justify-between gap-2">
              <Skeleton className="h-3.5 w-16" />
              <Skeleton className="h-8 w-8 rounded-[8px]" />
            </div>
            <Skeleton className="relative mt-3 h-6 w-28" />
            <Skeleton className="relative mt-2.5 h-3.5 w-20" />
          </div>
        ))}
      </div>

      {/* 2 Chart cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="overflow-hidden rounded-[10px] border border-gray-6 bg-card">
          <div className="flex items-center justify-between border-b border-gray-6 px-4 py-3">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-4 w-20" />
          </div>
          <div className="p-4">
            <div className="flex h-[176px] items-end gap-3">
              {[72, 54, 88, 38, 62].map((h, i) => (
                <Skeleton
                  key={i}
                  className="flex-1 rounded-[8px]"
                  style={{ height: `${h}%` }}
                />
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-hidden rounded-[10px] border border-gray-6 bg-card">
          <div className="flex items-center justify-between border-b border-gray-6 px-4 py-3">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-5 w-16 rounded-[4px]" />
          </div>
          <div className="space-y-5 p-4">
            <Skeleton className="h-6 w-36" />
            <div className="space-y-2.5 pt-4">
              <Skeleton className="h-4 w-full rounded-full" />
              <div className="flex gap-3 pt-2">
                <Skeleton className="h-3.5 w-16" />
                <Skeleton className="h-3.5 w-16" />
                <Skeleton className="h-3.5 w-16" />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 2 Bottom cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {[0, 1].map((card) => (
          <div
            key={card}
            className="overflow-hidden rounded-[10px] border border-gray-6 bg-card"
          >
            <div className="flex items-center justify-between border-b border-gray-6 px-4 py-3">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-5 w-16" />
            </div>
            <div className="divide-y divide-gray-6">
              {[0, 1, 2, 3].map((row) => (
                <div key={row} className="flex items-center justify-between gap-3 px-4 py-3">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-4 w-20" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Transaction list rows skeleton
 */
export function TransactionsListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="divide-y divide-gray-6" aria-busy="true" data-testid="transactions-skeleton">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-center gap-2">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-4 w-10 rounded-[4px]" />
            </div>
            <div className="flex items-center gap-2">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-3 w-14" />
            </div>
          </div>
          <Skeleton className="h-4 w-20 shrink-0" />
        </div>
      ))}
    </div>
  );
}

/**
 * Calendar skeleton supporting both Month (7-col grid + day list) and Year (12-month grid)
 */
export function CalendarGridSkeleton({ mode }: { mode: 'month' | 'year' }) {
  if (mode === 'year') {
    return (
      <div
        className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
        aria-busy="true"
        data-testid="calendar-year-skeleton"
      >
        {Array.from({ length: 12 }).map((_, i) => (
          <div key={i} className="space-y-2.5 rounded-[10px] border border-gray-6 bg-card p-3.5">
            <div className="flex items-center justify-between">
              <Skeleton className="h-4 w-12" />
              <Skeleton className="h-4 w-10" />
            </div>
            <Skeleton className="h-1.5 w-full rounded-full" />
            <div className="space-y-1.5 pt-1">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-3.5 w-20" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div
      className="grid grid-cols-1 items-start gap-4 xl:grid-cols-3"
      aria-busy="true"
      data-testid="calendar-month-skeleton"
    >
      <div className="overflow-hidden rounded-[8px] border border-gray-6 bg-card xl:col-span-2">
        <div className="grid grid-cols-7 border-b border-gray-6 bg-rail px-2 py-2.5">
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="flex justify-center">
              <Skeleton className="h-3 w-5" />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {Array.from({ length: 35 }).map((_, i) => (
            <div
              key={i}
              className="flex min-h-[68px] flex-col justify-between border-b border-r border-gray-6 p-2 [&:nth-child(7n)]:border-r-0 [&:nth-last-child(-n+7)]:border-b-0"
            >
              <Skeleton className="h-4 w-5" />
              <Skeleton className="ml-auto h-3 w-12" />
            </div>
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-[8px] border border-gray-6 bg-card">
        <div className="flex items-center justify-between border-b border-gray-6 bg-rail px-4 py-3">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-7 w-20 rounded-[6px]" />
        </div>
        <TransactionsListSkeleton rows={4} />
      </div>
    </div>
  );
}

/**
 * AA Center skeleton (summary strip + member balance cards)
 */
export function AACenterSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" data-testid="aa-skeleton">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-gray-6 bg-card p-3.5">
        <div className="flex items-center gap-2">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-5 w-16 rounded-[4px]" />
        </div>
        <div className="flex items-center gap-4">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-24" />
        </div>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-2.5">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="space-y-3 rounded-[8px] border border-gray-6 bg-card p-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Skeleton className="h-6 w-6 rounded-full" />
                <Skeleton className="h-4 w-20" />
              </div>
              <Skeleton className="h-3.5 w-14" />
            </div>
            <div className="flex items-baseline justify-between">
              <Skeleton className="h-3.5 w-12" />
              <Skeleton className="h-6 w-24" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Generic Panel Rows Skeleton (Collaboration & Settings)
 */
export function PanelRowsSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div
      className="overflow-hidden rounded-[8px] border border-gray-6 bg-card"
      aria-busy="true"
      data-testid="panel-rows-skeleton"
    >
      <div className="flex items-center justify-between border-b border-gray-6 bg-rail px-4 py-3">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-4 w-12" />
      </div>
      <div className="divide-y divide-gray-6">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="flex items-center gap-2.5">
              <Skeleton className="h-6 w-6 rounded-full" />
              <Skeleton className="h-4 w-32" />
            </div>
            <Skeleton className="h-6 w-16 rounded-[6px]" />
          </div>
        ))}
      </div>
    </div>
  );
}
