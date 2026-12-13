import { useEffect, useState } from 'react';
import { hashSessionId } from '@skysworn/shared';

export const SESSION_ID_STORAGE_KEY = 'skysworn.sessionId';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** One id per tab: sessionStorage survives a reload (F5) but not a new tab (spec §3). */
function readOrCreateSessionId(): string {
  const stored = sessionStorage.getItem(SESSION_ID_STORAGE_KEY);
  if (stored && UUID_V4.test(stored)) return stored;
  const created = crypto.randomUUID();
  sessionStorage.setItem(SESSION_ID_STORAGE_KEY, created);
  return created;
}

export interface SessionIdentity {
  /** Secret: sent only in the lock body and the release header (Q2). */
  sessionId: string;
  /** Public `lockedBy` value of this tab's locks; undefined until computed. */
  sessionHash: string | undefined;
}

export function useSessionId(): SessionIdentity {
  const [sessionId] = useState(readOrCreateSessionId);
  const [sessionHash, setSessionHash] = useState<string>();

  useEffect(() => {
    let active = true;
    void hashSessionId(sessionId).then((hash) => {
      if (active) setSessionHash(hash);
    });
    return () => {
      active = false;
    };
  }, [sessionId]);

  return { sessionId, sessionHash };
}
