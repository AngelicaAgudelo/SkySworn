import { Inject, Injectable } from '@nestjs/common';
import type Redis from 'ioredis';
import { REDIS_CLIENT } from '../../common/redis/redis.constants';
import type { SeatLockPort } from '../ports/seat-lock.port';
import { seatLockPattern } from '../seat-lock.keys';

const SCAN_COUNT = 200;

/**
 * SCAN instead of KEYS (which blocks the server), one cursor per flight, each round sent
 * as a single pipeline. Redis never returns expired keys, so only active locks count.
 */
@Injectable()
export class RedisSeatLockAdapter implements SeatLockPort {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  async countActiveLocks(flightIds: readonly string[]): Promise<Map<string, number>> {
    const ids = [...new Set(flightIds)];
    // SCAN may return the same key on more than one page.
    const keys = new Map(ids.map((id) => [id, new Set<string>()]));
    let pending = ids.map((id) => ({ id, cursor: '0' }));

    while (pending.length > 0) {
      const pipeline = this.redis.pipeline();
      for (const { id, cursor } of pending) {
        pipeline.scan(cursor, 'MATCH', seatLockPattern(id), 'COUNT', SCAN_COUNT);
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

    return new Map(ids.map((id) => [id, keys.get(id)?.size ?? 0]));
  }
}
