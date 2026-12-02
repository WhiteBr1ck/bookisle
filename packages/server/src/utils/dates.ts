import { badRequest } from '../errors.js';

export type RecurringFrequency = 'daily' | 'weekly' | 'monthly' | 'yearly';

export function nowIso(): string {
  return new Date().toISOString();
}

export function todayDateStr(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function isDateOnly(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function normalizeOccurredAt(input?: string): string {
  if (!input || !input.trim()) {
    return nowIso();
  }
  const trimmed = input.trim();
  if (isDateOnly(trimmed)) {
    const d = new Date(`${trimmed}T12:00:00.000Z`);
    if (Number.isNaN(d.getTime())) {
      throw badRequest(`无效的日期格式: ${input}`);
    }
    return d.toISOString();
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw badRequest(`无效的时间格式: ${input}`);
  }
  return parsed.toISOString();
}

export function normalizeStartDateFilter(input: string): string {
  const trimmed = input.trim();
  if (isDateOnly(trimmed)) {
    return `${trimmed}T00:00:00.000Z`;
  }
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) {
    throw badRequest(`无效的开始日期: ${input}`);
  }
  return d.toISOString();
}

export function normalizeEndDateFilter(input: string): string {
  const trimmed = input.trim();
  if (isDateOnly(trimmed)) {
    return `${trimmed}T23:59:59.999Z`;
  }
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) {
    throw badRequest(`无效的结束日期: ${input}`);
  }
  return d.toISOString();
}

export function monthBounds(month: string): {
  month: string;
  year: number;
  monthNum: number;
  daysInMonth: number;
  startIso: string;
  endIso: string;
} {
  const match = /^(\d{4})-(\d{2})$/.exec(month.trim());
  if (!match) {
    throw badRequest('month 参数必须为 YYYY-MM 格式');
  }
  const year = Number(match[1]);
  const monthNum = Number(match[2]);
  if (monthNum < 1 || monthNum > 12) {
    throw badRequest('无效的月份，应在 01-12 之间');
  }
  const daysInMonth = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
  const paddedMonth = String(monthNum).padStart(2, '0');
  const paddedLastDay = String(daysInMonth).padStart(2, '0');
  return {
    month: `${year}-${paddedMonth}`,
    year,
    monthNum,
    daysInMonth,
    startIso: `${year}-${paddedMonth}-01T00:00:00.000Z`,
    endIso: `${year}-${paddedMonth}-${paddedLastDay}T23:59:59.999Z`,
  };
}

export function advanceRecurringDate(
  dateStr: string,
  frequency: RecurringFrequency,
  intervalCount = 1
): string {
  if (!isDateOnly(dateStr)) {
    throw badRequest(`无效的周期日期: ${dateStr}`);
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const step = Math.max(1, Math.trunc(intervalCount));

  if (frequency === 'daily') {
    const dt = new Date(Date.UTC(y, m - 1, d + step));
    return dt.toISOString().slice(0, 10);
  }
  if (frequency === 'weekly') {
    const dt = new Date(Date.UTC(y, m - 1, d + step * 7));
    return dt.toISOString().slice(0, 10);
  }
  if (frequency === 'monthly') {
    const totalMonths = (m - 1) + step;
    const nextYear = y + Math.floor(totalMonths / 12);
    const nextMonthZero = ((totalMonths % 12) + 12) % 12;
    const maxDay = new Date(Date.UTC(nextYear, nextMonthZero + 1, 0)).getUTCDate();
    const clampedDay = Math.min(d, maxDay);
    const dt = new Date(Date.UTC(nextYear, nextMonthZero, clampedDay));
    return dt.toISOString().slice(0, 10);
  }
  if (frequency === 'yearly') {
    const nextYear = y + step;
    const maxDay = new Date(Date.UTC(nextYear, m, 0)).getUTCDate();
    const clampedDay = Math.min(d, maxDay);
    const dt = new Date(Date.UTC(nextYear, m - 1, clampedDay));
    return dt.toISOString().slice(0, 10);
  }
  throw badRequest(`不支持的周期频率: ${String(frequency)}`);
}
