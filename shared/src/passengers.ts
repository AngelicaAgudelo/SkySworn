export const MIN_PASSENGERS = 1;
export const MAX_PASSENGERS = 6;
export const DEFAULT_PASSENGERS = 1;

const POSITIVE_INTEGER = /^[1-9][0-9]*$/;

/** Strict: only plain decimal digits in range; `1e0`, `02`, `+3` or ` 2` are rejected. */
export function parsePassengers(raw: unknown): number | null {
  if (typeof raw !== 'string' || !POSITIVE_INTEGER.test(raw)) return null;
  const value = Number(raw);
  return value >= MIN_PASSENGERS && value <= MAX_PASSENGERS ? value : null;
}
