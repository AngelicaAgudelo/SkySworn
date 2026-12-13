/**
 * The API clock, learned from the `Date` header of every answer (D6), so lock countdowns do
 * not depend on the local clock being right.
 *
 * `Date` has whole seconds: the server stamped it at some instant in [D, D + 1 s), and that
 * instant fell between sending the request and receiving the answer. Each answer therefore
 * bounds the offset (server − local) to an interval; intersecting the intervals of successive
 * answers narrows it well below a second. When they stop overlapping (the local clock jumped),
 * the estimate starts over from the latest answer.
 */
let bounds: { low: number; high: number } | null = null;

export function recordServerDate(
  dateHeader: string | null,
  sentAt: number,
  receivedAt: number,
): void {
  if (!dateHeader) return;
  const stamped = Date.parse(dateHeader);
  if (Number.isNaN(stamped)) return;

  const low = stamped - receivedAt;
  const high = stamped + 1000 - sentAt;
  if (!bounds || low > bounds.high || high < bounds.low) {
    bounds = { low, high };
    return;
  }
  bounds = { low: Math.max(bounds.low, low), high: Math.min(bounds.high, high) };
}

/** Milliseconds since the epoch on the server clock; the local clock until the first answer. */
export function serverNow(): number {
  if (!bounds) return Date.now();
  return Date.now() + Math.round((bounds.low + bounds.high) / 2);
}

export function resetServerClock(): void {
  bounds = null;
}
