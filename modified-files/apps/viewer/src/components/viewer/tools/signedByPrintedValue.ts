/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * Format `|value|` and sign it by what is PRINTED, not by the raw value: a
 * value that rounds to zero reads as zero, never `-0` or `+0`, because a sign
 * on nothing claims a direction (#11465). Comparing against the formatted
 * zero keeps this locale-safe. `plus` adds `+` to positive values.
 */
export function signedByPrintedValue(value: number, format: (magnitude: number) => string, plus: boolean): string {
  const magnitude = format(Math.abs(value));
  // Trassia: formatDistance schreibt genau null als «0.000 m», eine gerundete Null aber als «0.0 mm». Beide ohne Vorzeichen.
  if (Number.isNaN(value) || magnitude === format(0) || magnitude === format(Number.MIN_VALUE)) return magnitude;
  if (value < 0) return `-${magnitude}`;
  return plus ? `+${magnitude}` : magnitude;
}
