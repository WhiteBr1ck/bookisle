/**
 * Integer-cent monetary arithmetic utilities for BookIsle.
 *
 * CRITICAL INVARIANT:
 * All monetary amounts are represented as JavaScript safe integers in minor units
 * (分 / cents, where 100 = ¥1.00). Zero floating-point arithmetic is used anywhere
 * in parsing, formatting, splitting, balance aggregation, or debt simplification.
 */

export type Cents = number;

export const MAX_SAFE_CENTS: Cents = Number.MAX_SAFE_INTEGER;
export const MIN_SAFE_CENTS: Cents = Number.MIN_SAFE_INTEGER;

/** 100.00% expressed in integer basis points (1% = 100 bps, 0.01% = 1 bps). */
export const BASIS_POINTS_TOTAL = 10_000;

const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE_BIGINT = BigInt(Number.MIN_SAFE_INTEGER);

export type BookIsleMathErrorCode =
  | 'INVALID_CENTS'
  | 'NON_POSITIVE_AMOUNT'
  | 'NEGATIVE_AMOUNT'
  | 'AMOUNT_OVERFLOW'
  | 'INVALID_AMOUNT_FORMAT'
  | 'PRECISION_EXCEEDED'
  | 'INVALID_DIRECTION'
  | 'INVALID_SPLIT_MODE'
  | 'EMPTY_PAYERS'
  | 'EMPTY_PARTICIPANTS'
  | 'INVALID_MEMBER_ID'
  | 'DUPLICATE_MEMBER'
  | 'PAYER_SUM_MISMATCH'
  | 'PARTICIPANT_SUM_MISMATCH'
  | 'INVALID_PERCENTAGE'
  | 'PERCENTAGE_SUM_MISMATCH'
  | 'INVALID_SHARES'
  | 'ZERO_TOTAL_SHARES'
  | 'REFUND_EXCEEDS_ORIGINAL'
  | 'SELF_SETTLEMENT'
  | 'MISSING_SPLIT_RESULT'
  | 'NON_ZERO_SUM_BALANCES'
  | 'INVARIANT_VIOLATION';

export class BookIsleMathError extends Error {
  public readonly code: BookIsleMathErrorCode;

  constructor(code: BookIsleMathErrorCode, message: string) {
    super(message);
    this.name = 'BookIsleMathError';
    this.code = code;
  }
}

/**
 * Locale-independent lexicographical comparison by UTF-16 code units.
 * Guarantees deterministic tie-breaking across all OSes, runtimes, and browsers.
 */
export function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Asserts that `value` is a finite safe integer representing cents.
 */
export function assertSafeCents(value: unknown, fieldName = 'amountCents'): asserts value is Cents {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new BookIsleMathError(
      'INVALID_CENTS',
      `${fieldName} must be a safe integer (cents), received: ${String(value)}`,
    );
  }
}

/**
 * Asserts that `value` is a non-negative safe integer (`>= 0`).
 */
export function assertNonNegativeCents(
  value: unknown,
  fieldName = 'amountCents',
): asserts value is Cents {
  assertSafeCents(value, fieldName);
  if (value < 0) {
    throw new BookIsleMathError(
      'NEGATIVE_AMOUNT',
      `${fieldName} must be non-negative (>= 0), received: ${value}`,
    );
  }
}

/**
 * Asserts that `value` is a strictly positive safe integer (`> 0`).
 */
export function assertPositiveCents(
  value: unknown,
  fieldName = 'amountCents',
): asserts value is Cents {
  assertSafeCents(value, fieldName);
  if (value <= 0) {
    throw new BookIsleMathError(
      'NON_POSITIVE_AMOUNT',
      `${fieldName} must be strictly positive (> 0), received: ${value}`,
    );
  }
}

/**
 * Converts a BigInt cent value back to a safe JS integer, normalizing -0 to 0.
 */
export function bigIntToSafeCents(value: bigint, fieldName = 'amountCents'): Cents {
  if (value > MAX_SAFE_BIGINT || value < MIN_SAFE_BIGINT) {
    throw new BookIsleMathError(
      'AMOUNT_OVERFLOW',
      `${fieldName} exceeds JavaScript safe integer range: ${value.toString()}`,
    );
  }
  const num = Number(value);
  return num === 0 ? 0 : num;
}

/**
 * Overflow-checked integer addition in cents using BigInt internally.
 */
export function safeAddCents(a: Cents, b: Cents): Cents {
  assertSafeCents(a, 'a');
  assertSafeCents(b, 'b');
  return bigIntToSafeCents(BigInt(a) + BigInt(b), 'sum');
}

/**
 * Overflow-checked sum of cent values using BigInt internally.
 */
export function sumCents(values: readonly Cents[]): Cents {
  let total = 0n;
  for (let i = 0; i < values.length; i++) {
    const val = values[i];
    assertSafeCents(val, `values[${i}]`);
    total += BigInt(val);
  }
  return bigIntToSafeCents(total, 'sum');
}

/**
 * Expands a finite decimal string that may be in scientific notation (e.g. "1e-2" or "1.25e3")
 * into plain base-10 decimal notation using pure string manipulation (zero floating-point math).
 */
function expandScientificNotation(raw: string): string {
  const match = /^([+-]?)(\d+)(?:\.(\d*))?[eE]([+-]?\d+)$/.exec(raw);
  if (!match) {
    return raw;
  }
  const sign = match[1] ?? '';
  const intPart = match[2] ?? '';
  const fracPart = match[3] ?? '';
  const exp = Number.parseInt(match[4] ?? '0', 10);
  if (!Number.isSafeInteger(exp) || Math.abs(exp) > 100) {
    throw new BookIsleMathError(
      'AMOUNT_OVERFLOW',
      `Scientific notation exponent out of supported range: ${raw}`,
    );
  }

  const digits = intPart + fracPart;
  const decimalPos = intPart.length + exp;

  if (decimalPos <= 0) {
    return `${sign}0.${'0'.repeat(-decimalPos)}${digits}`;
  }
  if (decimalPos >= digits.length) {
    return `${sign}${digits}${'0'.repeat(decimalPos - digits.length)}`;
  }
  return `${sign}${digits.slice(0, decimalPos)}.${digits.slice(decimalPos)}`;
}

/**
 * Parses a decimal string with up to 2 fractional digits into a scaled integer (x 100)
 * using strictly string & BigInt operations — zero floating-point arithmetic.
 */
function parseTwoDecimalScaledInt(rawDecimal: string, label: string): Cents {
  const trimmed = rawDecimal.trim();
  if (trimmed.length === 0) {
    throw new BookIsleMathError('INVALID_AMOUNT_FORMAT', `${label} cannot be empty`);
  }

  const expanded = /[eE]/.test(trimmed) ? expandScientificNotation(trimmed) : trimmed;

  // Reject malformed commas
  if (expanded.includes(',')) {
    const parts = expanded.split('.');
    if (parts.length > 2) {
      throw new BookIsleMathError('INVALID_AMOUNT_FORMAT', `Invalid ${label}: "${rawDecimal}"`);
    }
    const intSection = parts[0] ?? '';
    const fracSection = parts[1];
    if (fracSection !== undefined && fracSection.includes(',')) {
      throw new BookIsleMathError(
        'INVALID_AMOUNT_FORMAT',
        `Commas are not allowed in fractional part of ${label}: "${rawDecimal}"`,
      );
    }
    if (/(?:^,)|(?:,$)|(?:,,)|(?:^[+-],)/.test(intSection)) {
      throw new BookIsleMathError(
        'INVALID_AMOUNT_FORMAT',
        `Malformed thousands separator in ${label}: "${rawDecimal}"`,
      );
    }
  }

  const normalized = expanded.replace(/,/g, '');
  const match = /^([+-])?(?:(\d+)(?:\.(\d*))?|\.(\d+))$/.exec(normalized);
  if (!match) {
    throw new BookIsleMathError('INVALID_AMOUNT_FORMAT', `Invalid ${label}: "${rawDecimal}"`);
  }

  const negative = match[1] === '-';
  const intPart = match[2] ?? '0';
  const fracPart = match[3] ?? match[4] ?? '';

  if (fracPart.length > 2) {
    const extraDigits = fracPart.slice(2);
    if (/[^0]/.test(extraDigits)) {
      throw new BookIsleMathError(
        'PRECISION_EXCEEDED',
        `${label} cannot have more than 2 decimal places: "${rawDecimal}"`,
      );
    }
  }

  const fracTwo = fracPart.slice(0, 2).padEnd(2, '0');
  const absScaled = BigInt(intPart) * 100n + BigInt(fracTwo);
  const signedScaled = negative && absScaled !== 0n ? -absScaled : absScaled;

  return bigIntToSafeCents(signedScaled, label);
}

/**
 * Parses a Yuan (or major currency unit) string or finite number into exact integer cents.
 *
 * Examples:
 * - `parseYuanToCents("19.99")` -> `1999`
 * - `parseYuanToCents(19.99)` -> `1999`
 * - `parseYuanToCents("¥1,234.50")` -> `123450`
 * - `parseYuanToCents("-¥0.05")` -> `-5`
 * - `parseYuanToCents("100.000")` -> `10000`
 * - `parseYuanToCents("100.005")` -> throws BookIsleMathError('PRECISION_EXCEEDED')
 */
export function parseYuanToCents(input: string | number): Cents {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) {
      throw new BookIsleMathError(
        'INVALID_AMOUNT_FORMAT',
        `Amount must be a finite number, received: ${String(input)}`,
      );
    }
    return parseTwoDecimalScaledInt(String(input), 'amount');
  }

  if (typeof input !== 'string') {
    throw new BookIsleMathError(
      'INVALID_AMOUNT_FORMAT',
      `Amount must be a string or number, received: ${typeof input}`,
    );
  }

  let s = input.trim();
  if (s.length === 0) {
    throw new BookIsleMathError('INVALID_AMOUNT_FORMAT', 'Amount string cannot be empty');
  }

  let sign = '';
  if (s[0] === '+' || s[0] === '-') {
    sign = s[0];
    s = s.slice(1).trim();
  }

  // Strip a single optional leading currency symbol
  if (/^[¥￥$€£]/.test(s)) {
    s = s.slice(1).trim();
  }

  // Allow sign immediately after currency symbol (e.g. "¥-12.34"), but never a second sign
  if (sign === '' && (s[0] === '+' || s[0] === '-')) {
    sign = s[0];
    s = s.slice(1).trim();
  }

  if (s.length === 0 || s[0] === '+' || s[0] === '-') {
    throw new BookIsleMathError('INVALID_AMOUNT_FORMAT', `Invalid amount: "${input}"`);
  }

  return parseTwoDecimalScaledInt(`${sign}${s}`, 'amount');
}

export interface FormatCentsOptions {
  /** Currency symbol prefix. Default: `'¥'`. */
  currencySymbol?: string;
  /** Whether to include the currency symbol. Default: `true`. */
  showSymbol?: boolean;
  /** Whether to prefix strictly positive values with `'+'`. Default: `false`. */
  showPlusSign?: boolean;
  /** Whether to group whole units with commas (e.g. `1,234.56`). Default: `true`. */
  thousandsSeparator?: boolean;
}

/**
 * Formats integer cents into a human-readable currency string using pure BigInt division/modulo.
 *
 * Examples:
 * - `formatCents(10000)` -> `"¥100.00"`
 * - `formatCents(-3333)` -> `"-¥33.33"`
 * - `formatCents(6667, { showPlusSign: true })` -> `"+¥66.67"`
 * - `formatCents(123456, { showSymbol: false, thousandsSeparator: false })` -> `"1234.56"`
 */
export function formatCents(cents: Cents, options: FormatCentsOptions = {}): string {
  assertSafeCents(cents, 'cents');

  const {
    currencySymbol = '¥',
    showSymbol = true,
    showPlusSign = false,
    thousandsSeparator = true,
  } = options;

  const negative = cents < 0;
  const abs = negative ? -BigInt(cents) : BigInt(cents);
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, '0');

  let wholeStr = whole.toString();
  if (thousandsSeparator) {
    wholeStr = wholeStr.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  const signPrefix = negative ? '-' : cents > 0 && showPlusSign ? '+' : '';
  const symbolPrefix = showSymbol ? currencySymbol : '';

  return `${signPrefix}${symbolPrefix}${wholeStr}.${frac}`;
}

/**
 * Converts integer cents into a plain decimal string without currency symbol or commas.
 * Useful for CSV export and form input values (e.g. `-12345` -> `"-123.45"`).
 */
export function centsToDecimalString(cents: Cents): string {
  return formatCents(cents, {
    showSymbol: false,
    thousandsSeparator: false,
    showPlusSign: false,
  });
}

/**
 * Parses a percentage value (0..100, up to 2 decimal places, optional trailing `%`)
 * into integer basis points (`0..10000`), using zero floating-point math.
 *
 * Examples:
 * - `parsePercentToBasisPoints("33.33%")` -> `3333`
 * - `parsePercentToBasisPoints(50)` -> `5000`
 * - `parsePercentToBasisPoints("0.01")` -> `1`
 */
export function parsePercentToBasisPoints(input: string | number): number {
  let raw: string;
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) {
      throw new BookIsleMathError(
        'INVALID_PERCENTAGE',
        `Percentage must be finite, received: ${String(input)}`,
      );
    }
    raw = String(input);
  } else if (typeof input === 'string') {
    raw = input.trim();
    if (raw.endsWith('%')) {
      raw = raw.slice(0, -1).trim();
    }
  } else {
    throw new BookIsleMathError(
      'INVALID_PERCENTAGE',
      `Percentage must be a string or number, received: ${typeof input}`,
    );
  }

  const bps = parseTwoDecimalScaledInt(raw, 'percentage');
  if (bps < 0 || bps > BASIS_POINTS_TOTAL) {
    throw new BookIsleMathError(
      'INVALID_PERCENTAGE',
      `Percentage must be between 0% and 100% (0..${BASIS_POINTS_TOTAL} bps), received: ${bps} bps`,
    );
  }
  return bps;
}

export interface FormatBasisPointsOptions {
  /** Remove trailing zeros after decimal point (e.g. `50.00%` -> `50%`). Default: `true`. */
  trimTrailingZeros?: boolean;
  /** Append `%` suffix. Default: `true`. */
  showPercentSign?: boolean;
}

/**
 * Formats integer basis points (`0..10000`) into a percentage string using pure BigInt math.
 */
export function formatBasisPoints(
  basisPoints: number,
  options: FormatBasisPointsOptions = {},
): string {
  assertSafeCents(basisPoints, 'basisPoints');
  const { trimTrailingZeros = true, showPercentSign = true } = options;

  const negative = basisPoints < 0;
  const abs = negative ? -BigInt(basisPoints) : BigInt(basisPoints);
  const whole = abs / 100n;
  let frac = (abs % 100n).toString().padStart(2, '0');

  if (trimTrailingZeros) {
    frac = frac.replace(/0+$/, '');
  }

  const sign = negative ? '-' : '';
  const suffix = showPercentSign ? '%' : '';
  return frac.length > 0 ? `${sign}${whole.toString()}.${frac}${suffix}` : `${sign}${whole.toString()}${suffix}`;
}
