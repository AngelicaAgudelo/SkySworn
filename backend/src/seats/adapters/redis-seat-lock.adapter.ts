import { Inject, Injectable } from '@nestjs/common';
import type Redis from 'ioredis';
import { REDIS_CLIENT } from '../../common/redis/redis.constants';
import type {
  AcquireLockRequest,
  AcquireLockResult,
  ActiveSeatLock,
  ClaimExpiredLocksResult,
  ReleaseLockOutcome,
  ReleaseLockRequest,
  SeatLockPort,
} from '../ports/seat-lock.port';
import { SeatLockUnavailableError } from '../seat-lock.errors';
import {
  EXPIRATIONS_KEY,
  expirationMember,
  flightLockKeyPrefix,
  flightLocksPattern,
  HOLDERS_KEY,
  LOCK_KEY_PREFIX,
  lockKey,
  SESSION_LOCKS_PREFIX,
  sessionLocksKey,
} from '../seat-lock.keys';
import {
  ACQUIRE_LOCK_SCRIPT,
  CLAIM_EXPIRED_LOCKS_SCRIPT,
  RELEASE_BOOKED_LOCKS_SCRIPT,
  RELEASE_LOCK_SCRIPT,
} from './seat-lock.scripts';

const SCAN_COUNT = 200;
const ACQUIRE_COMMAND = 'skyswornAcquireSeatLock';
const RELEASE_COMMAND = 'skyswornReleaseSeatLock';
const CLAIM_COMMAND = 'skyswornClaimExpiredSeatLocks';
const RELEASE_BOOKED_COMMAND = 'skyswornReleaseBookedSeatLocks';
const RELEASE_OUTCOMES: ReadonlySet<string> = new Set(['RELEASED', 'NOT_OWNER', 'NOT_FOUND']);

type ScriptReply = [outcome: string, expiresAt?: string];

/** ioredis runs a defined command with EVALSHA and falls back to EVAL once per connection. */
interface SeatLockCommands {
  [ACQUIRE_COMMAND](...args: string[]): Promise<ScriptReply>;
  [RELEASE_COMMAND](...args: string[]): Promise<string>;
  [CLAIM_COMMAND](...args: string[]): Promise<[read: number, claimed: string[]]>;
  [RELEASE_BOOKED_COMMAND](...args: string[]): Promise<string>;
}

/** The session in a lock value, or null when the value is missing or unreadable. */
function holderOf(value: string | null): string | null {
  if (value === null) return null;
  try {
    const { sessionId } = (JSON.parse(value) ?? {}) as Record<string, unknown>;
    return typeof sessionId === 'string' ? sessionId : null;
  } catch {
    return null;
  }
}

function parseLock(key: string, value: string | null, now: number): ActiveSeatLock | null {
  if (value === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return null;
  }
  const { sessionId, expiresAt } = (parsed ?? {}) as Record<string, unknown>;
  if (typeof sessionId !== 'string' || typeof expiresAt !== 'string') return null;
  const expiry = Date.parse(expiresAt);
  if (Number.isNaN(expiry) || expiry <= now) return null;
  return { seatId: key.slice(key.lastIndexOf(':') + 1), sessionId, expiresAt };
}

/**
 * SCAN instead of KEYS (which blocks the server), one cursor per flight, each round sent
 * as a single pipeline. Redis never returns expired keys, so only active locks count.
 */
@Injectable()
export class RedisSeatLockAdapter implements SeatLockPort {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {
    redis.defineCommand(ACQUIRE_COMMAND, { numberOfKeys: 4, lua: ACQUIRE_LOCK_SCRIPT });
    redis.defineCommand(RELEASE_COMMAND, { numberOfKeys: 4, lua: RELEASE_LOCK_SCRIPT });
    redis.defineCommand(CLAIM_COMMAND, { numberOfKeys: 2, lua: CLAIM_EXPIRED_LOCKS_SCRIPT });
    redis.defineCommand(RELEASE_BOOKED_COMMAND, {
      numberOfKeys: 3,
      lua: RELEASE_BOOKED_LOCKS_SCRIPT,
    });
  }

  private get commands(): SeatLockCommands {
    return this.redis as unknown as SeatLockCommands;
  }

  async acquireLock(request: AcquireLockRequest): Promise<AcquireLockResult> {
    const { flightId, seatId, sessionId, maxSeats, ttlSeconds } = request;
    const keys = [
      lockKey(flightId, seatId),
      sessionLocksKey(flightId, sessionId),
      EXPIRATIONS_KEY,
      HOLDERS_KEY,
    ];
    const args = [
      sessionId,
      seatId,
      String(maxSeats),
      String(ttlSeconds),
      flightLockKeyPrefix(flightId),
      expirationMember(flightId, seatId),
    ];

    const [outcome, expiresAt] = await this.unavailableOnError(() =>
      this.commands[ACQUIRE_COMMAND](...keys, ...args),
    );
    if (outcome === 'TAKEN' || outcome === 'LIMIT_REACHED') return { outcome };
    if ((outcome === 'ACQUIRED' || outcome === 'ALREADY_HELD') && expiresAt) {
      return { outcome, lock: { seatId, sessionId, expiresAt } };
    }
    throw new SeatLockUnavailableError(new Error(`Unexpected lock script reply: ${outcome}`));
  }

  async releaseLock(request: ReleaseLockRequest): Promise<ReleaseLockOutcome> {
    const { flightId, seatId, sessionId } = request;
    const keys = [
      lockKey(flightId, seatId),
      sessionLocksKey(flightId, sessionId),
      EXPIRATIONS_KEY,
      HOLDERS_KEY,
    ];
    const args = [sessionId, seatId, expirationMember(flightId, seatId)];

    const outcome = await this.unavailableOnError(() =>
      this.commands[RELEASE_COMMAND](...keys, ...args),
    );
    if (RELEASE_OUTCOMES.has(outcome)) return outcome as ReleaseLockOutcome;
    throw new SeatLockUnavailableError(new Error(`Unexpected release script reply: ${outcome}`));
  }

  async getSessionLocks(flightId: string, sessionId: string): Promise<ActiveSeatLock[]> {
    const sessionKey = sessionLocksKey(flightId, sessionId);

    return this.unavailableOnError(async () => {
      const seatIds = await this.redis.smembers(sessionKey);
      if (seatIds.length === 0) return [];
      const keys = seatIds.map((seatId) => lockKey(flightId, seatId));
      const values = await this.redis.mget(keys);
      const now = Date.now();
      // The index may still list a seat whose lock expired or changed hands.
      return keys.flatMap((key, i) => {
        const lock = parseLock(key, values[i] ?? null, now);
        return lock?.sessionId === sessionId ? [lock] : [];
      });
    });
  }

  /** One MGET: Redis answers it atomically, and an expired key reads as null. */
  async verifyOwnership(
    flightId: string,
    sessionId: string,
    seatIds: readonly string[],
  ): Promise<string[]> {
    const keys = seatIds.map((seatId) => lockKey(flightId, seatId));
    if (keys.length === 0) return [];
    const values = await this.unavailableOnError(() => this.redis.mget(keys));
    return seatIds.filter((_, i) => holderOf(values[i] ?? null) !== sessionId);
  }

  async releaseBookedLocks(
    flightId: string,
    sessionId: string,
    seatIds: readonly string[],
  ): Promise<void> {
    if (seatIds.length === 0) return;
    // Validates every id before any of them reaches a key.
    seatIds.forEach((seatId) => expirationMember(flightId, seatId));
    await this.unavailableOnError(() =>
      this.commands[RELEASE_BOOKED_COMMAND](
        sessionLocksKey(flightId, sessionId),
        EXPIRATIONS_KEY,
        HOLDERS_KEY,
        sessionId,
        flightLockKeyPrefix(flightId),
        flightId,
        ...seatIds,
      ),
    );
  }

  async claimExpiredLocks(limit: number): Promise<ClaimExpiredLocksResult> {
    const [read, members] = await this.unavailableOnError(() =>
      this.commands[CLAIM_COMMAND](
        EXPIRATIONS_KEY,
        HOLDERS_KEY,
        String(limit),
        LOCK_KEY_PREFIX,
        SESSION_LOCKS_PREFIX,
      ),
    );
    const claimed = members.map((member) => {
      const [flightId, seatId] = member.split(':');
      return { flightId, seatId };
    });
    return { claimed, hasMore: read >= limit };
  }

  async countActiveLocks(flightIds: readonly string[]): Promise<Map<string, number>> {
    const ids = [...new Set(flightIds)];
    if (ids.length === 0) return new Map();
    const patterns = new Map(ids.map((id) => [id, flightLocksPattern(id)]));

    const keys = await this.unavailableOnError(() => this.scanLockKeys(patterns));
    return new Map(ids.map((id) => [id, keys.get(id)?.size ?? 0]));
  }

  async getFlightLocks(flightId: string): Promise<ActiveSeatLock[]> {
    const pattern = flightLocksPattern(flightId);

    return this.unavailableOnError(async () => {
      const keys = [
        ...((await this.scanLockKeys(new Map([[flightId, pattern]]))).get(flightId) ?? []),
      ];
      if (keys.length === 0) return [];
      // A key may expire between SCAN and MGET: its value comes back as null.
      const values = await this.redis.mget(keys);
      const now = Date.now();
      return keys.flatMap((key, i) => parseLock(key, values[i] ?? null, now) ?? []);
    });
  }

  private async unavailableOnError<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      throw new SeatLockUnavailableError(error);
    }
  }

  private async scanLockKeys(patterns: Map<string, string>): Promise<Map<string, Set<string>>> {
    const ids = [...patterns.keys()];
    // SCAN may return the same key on more than one page.
    const keys = new Map(ids.map((id) => [id, new Set<string>()]));
    let pending = ids.map((id) => ({ id, cursor: '0' }));

    while (pending.length > 0) {
      const pipeline = this.redis.pipeline();
      for (const { id, cursor } of pending) {
        pipeline.scan(cursor, 'MATCH', patterns.get(id) as string, 'COUNT', SCAN_COUNT);
      }
      const results = (await pipeline.exec()) ?? [];

      pending = pending.flatMap(({ id }, i) => {
        const [error, reply] = results[i] ?? [new Error('Missing SCAN reply'), null];
        if (error) throw error;
        const [nextCursor, found] = reply as [string, string[]];
        found.forEach((key) => keys.get(id)?.add(key));
        return nextCursor === '0' ? [] : [{ id, cursor: nextCursor }];
      });
    }

    return keys;
  }
}
