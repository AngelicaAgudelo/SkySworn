const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Fecha UTC actual como `YYYY-MM-DD` (decisión Q6: "hoy" = fecha UTC, igual que el servidor). */
export function todayUtc(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** `YYYY-MM-DD` estricto que corresponde a un día real del calendario. */
export function isCalendarDate(value: string): boolean {
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;
  const [, y, m, d] = match.map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}
