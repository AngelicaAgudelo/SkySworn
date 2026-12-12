import { Inject, Injectable } from '@nestjs/common';
import type Redis from 'ioredis';
import { REDIS_CLIENT } from '../../common/redis/redis.constants';
import type { SeatLockPort } from '../ports/seat-lock.port';
import { seatLockPattern } from '../seat-lock.keys';

const SCAN_COUNT = 200;

/**
 * Adaptador de solo lectura sobre Redis. Usa SCAN (no KEYS, que bloquea el servidor)
 * con un cursor por vuelo; cada ronda envía los SCAN pendientes en un único pipeline.
 * Redis no devuelve llaves con TTL vencido, así que solo se cuentan bloqueos vigentes.
 */
@Injectable()
export class RedisSeatLockAdapter implements SeatLockPort {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  async countActiveLocks(flightIds: readonly string[]): Promise<Map<string, number>> {
    const ids = [...new Set(flightIds)];
    // SCAN puede repetir llaves entre páginas: se deduplican por vuelo.
    const keys = new Map(ids.map((id) => [id, new Set<string>()]));
    let pending = ids.map((id) => ({ id, cursor: '0' }));

    while (pending.length > 0) {
      const pipeline = this.redis.pipeline();
      for (const { id, cursor } of pending) {
        pipeline.scan(cursor, 'MATCH', seatLockPattern(id), 'COUNT', SCAN_COUNT);
      }
      const results = (await pipeline.exec()) ?? [];

      pending = pending.flatMap(({ id }, i) => {
        const [error, reply] = results[i] ?? [new Error('Respuesta de SCAN ausente'), null];
        if (error) throw error;
        const [nextCursor, found] = reply as [string, string[]];
        found.forEach((key) => keys.get(id)?.add(key));
        return nextCursor === '0' ? [] : [{ id, cursor: nextCursor }];
      });
    }

    return new Map(ids.map((id) => [id, keys.get(id)?.size ?? 0]));
  }
}
