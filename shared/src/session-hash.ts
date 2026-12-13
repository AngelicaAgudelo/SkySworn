/**
 * Public identity of a lock holder (Q2): publishing the raw sessionId would let anyone
 * send it as `x-session-id` and release other people's seats. Web Crypto runs in Node
 * and in the browser, so both sides compute the same digest.
 */
export async function hashSessionId(sessionId: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(sessionId),
  );
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
