const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function bookingIdempotencyStorageKey(flightId: string): string {
  return `skysworn.bookingIdempotencyKey.${flightId}`;
}

/** Q11: one UUID v4 per checkout visit, kept across F5 in sessionStorage and cleared on success. */
export function readOrCreateIdempotencyKey(flightId: string): string {
  const storageKey = bookingIdempotencyStorageKey(flightId);
  const stored = sessionStorage.getItem(storageKey);
  if (stored && UUID_V4.test(stored)) return stored;
  const created = crypto.randomUUID();
  sessionStorage.setItem(storageKey, created);
  return created;
}

export function clearIdempotencyKey(flightId: string): void {
  sessionStorage.removeItem(bookingIdempotencyStorageKey(flightId));
}
