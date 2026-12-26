/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

function supportedLocale(locale: string): string {
  try {
    Intl.getCanonicalLocales(locale);
    return locale;
  } catch (error) {
    if (error instanceof RangeError) return 'en';
    throw error;
  }
}

/** Trassia: number format per catalogue language, e.g. texts `de` with numbers `de-CH`. Without an entry the language itself applies. */
const numberLocales = new Map<string, string>();

export function setNumberLocale(locale: string, numberLocale: string): void {
  numberLocales.set(locale, numberLocale);
}

/**
 * Trassia: typed number as `Number()` reads it. Grouping by `'`, `’` or spaces is
 * dropped and one comma is a decimal point ("47,28"). "1,234" could be either and
 * keeps its comma, so callers refuse it instead of storing a guess.
 */
export function plainNumberText(input: string): string {
  const text = input.replace(/['\u2019\s]/g, '');
  if (!/^[^.,]*,[^.,]*$/.test(text) || /^[-+]?[1-9]\d{0,2},\d{3}$/.test(text)) return text;
  return text.replace(',', '.');
}

export function formatLocaleNumber(locale: string, value: number, options?: Intl.NumberFormatOptions): string {
  const mapped = numberLocales.get(locale);
  const text = new Intl.NumberFormat(supportedLocale(mapped ?? locale), options).format(value);
  return mapped ? text.replaceAll('\u2019', "'") : text;
}

export function localeCount(locale: string, count: number): { count: number; countDisplay: string } {
  return { count, countDisplay: formatLocaleNumber(locale, count) };
}

/** Parse a number written with the active locale's digits and separators. */
export function parseLocaleNumber(locale: string, input: string): number | null {
  const mapped = numberLocales.get(locale);
  const canonicalLocale = supportedLocale(mapped ?? locale);
  const formatter = new Intl.NumberFormat(canonicalLocale, { useGrouping: true });
  const parts = formatter.formatToParts(-12345.6);
  const group = parts.find((part) => part.type === 'group')?.value;
  const decimal = parts.find((part) => part.type === 'decimal')?.value ?? '.';
  const minus = parts.find((part) => part.type === 'minusSign')?.value ?? '-';
  const digitFormatter = new Intl.NumberFormat(canonicalLocale, { useGrouping: false });
  const digits = new Map(
    Array.from({ length: 10 }, (_, digit) => [digitFormatter.format(digit), String(digit)]),
  );
  let normalized = input.trim().replace(/[\u200e\u200f\u061c]/g, '');
  if (mapped) normalized = plainNumberText(normalized);
  for (const [localized, ascii] of digits) normalized = normalized.replaceAll(localized, ascii);
  if (group) normalized = normalized.replaceAll(group, '');
  normalized = normalized.replaceAll(decimal, '.').replaceAll(minus, '-');
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(normalized)) return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

export function formatLocaleList(locale: string, values: readonly string[]): string {
  return new Intl.ListFormat(supportedLocale(locale), { style: 'long', type: 'conjunction' }).format(values);
}

/**
 * A list of values that are one quantity's components (`0, 0, -1`), with no
 * conjunction. Where the locale's decimal separator is a comma, items are
 * separated by `; ` so `1,5; 0` is never read as three numbers.
 */
export function formatLocaleValueList(locale: string, values: readonly string[]): string {
  const decimal = new Intl.NumberFormat(supportedLocale(numberLocales.get(locale) ?? locale)).formatToParts(1.5).find((part) => part.type === 'decimal')?.value;
  return values.join(decimal === ',' ? '; ' : ', ');
}

export function formatLocaleDate(
  locale: string,
  value: number | Date,
  options: Intl.DateTimeFormatOptions,
): string {
  return new Intl.DateTimeFormat(supportedLocale(locale), options).format(value);
}
