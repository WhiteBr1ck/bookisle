export function formatMoney(cents: number, opts?: { showSign?: boolean; currency?: string }): string {
  const safe = Number.isFinite(cents) ? Math.trunc(cents) : 0;
  const symbol = opts?.currency === 'USD' ? '$' : '¥';
  const abs = Math.abs(safe);
  const yuan = Math.floor(abs / 100);
  const fen = abs % 100;
  const formatted = `${yuan.toLocaleString('en-US')}.${String(fen).padStart(2, '0')}`;
  if (safe < 0) return `-${symbol}${formatted}`;
  if (opts?.showSign && safe > 0) return `+${symbol}${formatted}`;
  return `${symbol}${formatted}`;
}

export function formatMoneyPlain(cents: number): string {
  const safe = Number.isFinite(cents) ? Math.trunc(cents) : 0;
  const abs = Math.abs(safe);
  const yuan = Math.floor(abs / 100);
  const fen = abs % 100;
  return `${safe < 0 ? '-' : ''}${yuan}.${String(fen).padStart(2, '0')}`;
}

/**
 * Strictly parses a decimal yuan string into integer cents with zero float arithmetic.
 * Returns null if invalid or negative.
 */
export function parseYuanStringToCents(raw: string): number | null {
  const trimmed = raw.trim().replace(/,/g, '');
  if (!trimmed) return null;
  const match = /^(\d+)(?:\.(\d{0,2}))?$/.exec(trimmed);
  if (!match) return null;
  const whole = Number.parseInt(match[1], 10);
  const fracRaw = match[2] ?? '';
  const frac = Number.parseInt(fracRaw.padEnd(2, '0'), 10);
  const total = whole * 100 + frac;
  if (!Number.isSafeInteger(total)) return null;
  return total;
}

export function todayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function currentMonthISO(): string {
  return todayISO().slice(0, 7);
}

export function currentYearNumber(): number {
  return new Date().getFullYear();
}

export function monthDateRange(month: string): { startDate: string; endDate: string } {
  const [yStr, mStr] = month.split('-');
  const year = Number.parseInt(yStr, 10);
  const monthIndex = Number.parseInt(mStr, 10);
  const lastDay = new Date(year, monthIndex, 0).getDate();
  return {
    startDate: `${month}-01`,
    endDate: `${month}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function yearDateRange(year: number): { startDate: string; endDate: string } {
  return {
    startDate: `${year}-01-01`,
    endDate: `${year}-12-31`,
  };
}

export function shiftMonth(month: string, delta: number): string {
  const [yStr, mStr] = month.split('-');
  const d = new Date(Number.parseInt(yStr, 10), Number.parseInt(mStr, 10) - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function formatMonthLabel(month: string, locale: 'zh-CN' | 'en-US'): string {
  const [y, m] = month.split('-');
  if (locale === 'zh-CN') return `${y}年${m}月`;
  const date = new Date(Number(y), Number(m) - 1, 1);
  return date.toLocaleDateString('en-US', { year: 'numeric', month: 'short' });
}

export function formatYearLabel(year: number, locale: 'zh-CN' | 'en-US'): string {
  return locale === 'zh-CN' ? `${year}年` : String(year);
}

export function formatShortMonthLabel(monthIndex: number, locale: 'zh-CN' | 'en-US'): string {
  if (locale === 'zh-CN') return `${monthIndex}月`;
  const date = new Date(2026, monthIndex - 1, 1);
  return date.toLocaleDateString('en-US', { month: 'short' });
}

export function formatShortDate(iso: string): string {
  if (!iso) return '';
  return iso.slice(0, 10);
}

export function formatDateTime(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16).replace('T', ' ');
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const h = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${m}-${day} ${h}:${min}`;
}

export function getMemberNetCents(m: {
  netBalanceCents?: number;
  netCents?: number;
  balanceCents?: number;
}): number {
  if (typeof m.netBalanceCents === 'number') return m.netBalanceCents;
  if (typeof m.netCents === 'number') return m.netCents;
  if (typeof m.balanceCents === 'number') return m.balanceCents;
  return 0;
}

export function getInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  return trimmed.slice(0, 1).toUpperCase();
}
