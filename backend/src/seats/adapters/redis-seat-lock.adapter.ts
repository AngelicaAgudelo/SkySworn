import { Inject, Injectable } from '@nestjs/common';
import type Redis from 'ioredis';
import { REDIS_CLIENT } from '../../common/redis/redis.constants';
import type { ActiveSeatLock, SeatLockPort } from '../ports/seat-lock.port';
import { SeatLockUnavailableError } from '../seat-lock.errors';
import { flightLocksPattern } from '../seat-lock.keys';

const SCAN_COUNT = 200;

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
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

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
