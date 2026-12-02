import { describe, expect, it } from 'vitest';
import {
  BASIS_POINTS_TOTAL,
  BookIsleMathError,
  assertNonNegativeCents,
  assertPositiveCents,
  assertSafeCents,
  centsToDecimalString,
  formatBasisPoints,
  formatCents,
  parsePercentToBasisPoints,
  parseYuanToCents,
  safeAddCents,
  sumCents,
} from '../src/index.js';

describe('money: integer-cent arithmetic', () => {
  describe('assertSafeCents / assertNonNegativeCents / assertPositiveCents', () => {
    it('accepts valid safe integers', () => {
      expect(() => assertSafeCents(0)).not.toThrow();
      expect(() => assertSafeCents(-100)).not.toThrow();
      expect(() => assertSafeCents(Number.MAX_SAFE_INTEGER)).not.toThrow();
      expect(() => assertNonNegativeCents(0)).not.toThrow();
      expect(() => assertPositiveCents(1)).not.toThrow();
    });

    it('rejects floats, NaN, Infinity, non-numbers, and out-of-range values', () => {
      for (const bad of [0.1, 19.99, NaN, Infinity, -Infinity, '100', null, undefined, Number.MAX_SAFE_INTEGER + 1]) {
        expect(() => assertSafeCents(bad)).toThrow(BookIsleMathError);
      }
      expect(() => assertNonNegativeCents(-1)).toThrow(BookIsleMathError);
      expect(() => assertPositiveCents(0)).toThrow(BookIsleMathError);
      expect(() => assertPositiveCents(-5)).toThrow(BookIsleMathError);
    });
  });

  describe('parseYuanToCents (zero float multiplication)', () => {
    it('parses classic IEEE-754 floating-point trap values with zero precision error', () => {
      expect(parseYuanToCents(0.1)).toBe(10);
      expect(parseYuanToCents(0.2)).toBe(20);
      expect(parseYuanToCents(19.99)).toBe(1999);
      expect(parseYuanToCents(1.13)).toBe(113);
      expect(parseYuanToCents(2.67)).toBe(267);
      expect(parseYuanToCents(35.85)).toBe(3585);
      expect(parseYuanToCents('19.99')).toBe(1999);
      expect(parseYuanToCents('0.01')).toBe(1);
      expect(parseYuanToCents('99999999.99')).toBe(9_999_999_999);
    });

    it('handles currency symbols, commas, signs, shorthand decimals, and trailing zeros', () => {
      expect(parseYuanToCents('¥1,234.56')).toBe(123_456);
      expect(parseYuanToCents('￥ 100')).toBe(10_000);
      expect(parseYuanToCents('-¥33.33')).toBe(-3333);
      expect(parseYuanToCents('¥-33.33')).toBe(-3333);
      expect(parseYuanToCents('+¥66.67')).toBe(6667);
      expect(parseYuanToCents('$0.5')).toBe(50);
      expect(parseYuanToCents('.5')).toBe(50);
      expect(parseYuanToCents('12.')).toBe(1200);
      expect(parseYuanToCents('100.0000')).toBe(10_000);
      expect(parseYuanToCents('12.3400')).toBe(1234);
      expect(parseYuanToCents(1e-2)).toBe(1);
      expect(parseYuanToCents(1.25e3)).toBe(125_000);
      expect(Object.is(parseYuanToCents('-0.00'), 0)).toBe(true);
      expect(Object.is(parseYuanToCents(-0), 0)).toBe(true);
    });

    it('rejects sub-cent precision and malformed strings', () => {
      expect(() => parseYuanToCents('100.005')).toThrowError(BookIsleMathError);
      expect(() => parseYuanToCents(1.005)).toThrowError(BookIsleMathError);
      expect(() => parseYuanToCents(1e-7)).toThrowError(BookIsleMathError);
      expect(() => parseYuanToCents('')).toThrowError(BookIsleMathError);
      expect(() => parseYuanToCents('   ')).toThrowError(BookIsleMathError);
      expect(() => parseYuanToCents('abc')).toThrowError(BookIsleMathError);
      expect(() => parseYuanToCents('.')).toThrowError(BookIsleMathError);
      expect(() => parseYuanToCents('¥')).toThrowError(BookIsleMathError);
      expect(() => parseYuanToCents('--10')).toThrowError(BookIsleMathError);
      expect(() => parseYuanToCents('-¥-10')).toThrowError(BookIsleMathError);
      expect(() => parseYuanToCents('1,234.5,6')).toThrowError(BookIsleMathError);
      expect(() => parseYuanToCents(',100')).toThrowError(BookIsleMathError);
      expect(() => parseYuanToCents('1,,000')).toThrowError(BookIsleMathError);
      expect(() => parseYuanToCents(NaN)).toThrowError(BookIsleMathError);
      expect(() => parseYuanToCents(Infinity)).toThrowError(BookIsleMathError);
    });
  });

  describe('formatCents & centsToDecimalString', () => {
    it('formats positive, negative, zero, and large cent values accurately', () => {
      expect(formatCents(0)).toBe('¥0.00');
      expect(formatCents(1)).toBe('¥0.01');
      expect(formatCents(10000)).toBe('¥100.00');
      expect(formatCents(123456)).toBe('¥1,234.56');
      expect(formatCents(-3333)).toBe('-¥33.33');
      expect(formatCents(6667, { showPlusSign: true })).toBe('+¥66.67');
      expect(formatCents(0, { showPlusSign: true })).toBe('¥0.00');
      expect(formatCents(123456, { currencySymbol: '$', thousandsSeparator: false })).toBe('$1234.56');
      expect(centsToDecimalString(-123456)).toBe('-1234.56');
      expect(centsToDecimalString(5)).toBe('0.05');
      expect(formatCents(90_071_992_547_409_91)).toBe('¥90,071,992,547,409.91');
    });
  });

  describe('parsePercentToBasisPoints & formatBasisPoints', () => {
    it('converts percentages to exact integer basis points and formats back', () => {
      expect(BASIS_POINTS_TOTAL).toBe(10_000);
      expect(parsePercentToBasisPoints('100%')).toBe(10_000);
      expect(parsePercentToBasisPoints(33.33)).toBe(3333);
      expect(parsePercentToBasisPoints('0.01%')).toBe(1);
      expect(parsePercentToBasisPoints('0')).toBe(0);

      expect(formatBasisPoints(5000)).toBe('50%');
      expect(formatBasisPoints(3333)).toBe('33.33%');
      expect(formatBasisPoints(3330)).toBe('33.3%');
      expect(formatBasisPoints(5000, { trimTrailingZeros: false })).toBe('50.00%');
      expect(formatBasisPoints(2500, { showPercentSign: false })).toBe('25');
    });

    it('rejects out-of-range or over-precise percentages', () => {
      expect(() => parsePercentToBasisPoints(-1)).toThrow(BookIsleMathError);
      expect(() => parsePercentToBasisPoints(100.01)).toThrow(BookIsleMathError);
      expect(() => parsePercentToBasisPoints('33.333%')).toThrow(BookIsleMathError);
    });
  });

  describe('safeAddCents & sumCents', () => {
    it('sums safely and rejects overflow', () => {
      expect(safeAddCents(100, -40)).toBe(60);
      expect(sumCents([100, 200, -300])).toBe(0);
      expect(() => safeAddCents(Number.MAX_SAFE_INTEGER, 1)).toThrow(BookIsleMathError);
      expect(() => sumCents([Number.MAX_SAFE_INTEGER, 10])).toThrow(BookIsleMathError);
    });
  });
});
