import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { RedisSeatLockAdapter } from '../src/seats/adapters/redis-seat-lock.adapter';
import { SeatLockUnavailableError } from '../src/seats/seat-lock.errors';
import { putSeatLock } from './support/flights.fixtures';

describe('RedisSeatLockAdapter (integration)', () => {
  let redis: Redis;
  let adapter: RedisSeatLockAdapter;
  const created: string[] = [];

  async function lock(flightId: string, ttlMs?: number) {
    created.push(await putSeatLock(redis, flightId, ttlMs));
  }

  beforeAll(() => {
    redis = new Redis(process.env.REDIS_URL as string, { maxRetriesPerRequest: 1 });
    adapter = new RedisSeatLockAdapter(redis);
  });

  afterAll(async () => {
    if (created.length > 0) await redis.del(...created);
    await redis.quit();
  });

  it('counts locks per flight across several keys and flights', async () => {
    const [a, b, c] = [randomUUID(), randomUUID(), randomUUID()];
    // More than one SCAN page for flight A.
    for (let i = 0; i < 250; i += 1) await lock(a);
    await lock(b);
    await lock(b);
    const lookalike = `lock:flight:${c}-other:seat:${randomUUID()}`;
    await redis.set(lookalike, '{}', 'EX', 60);
    created.push(lookalike);

    const counts = await adapter.countActiveLocks([a, b, c]);
    expect(counts.get(a)).toBe(250);
    expect(counts.get(b)).toBe(2);
    expect(counts.get(c)).toBe(0);
  });

  it('ignores keys from the retired seat-lock: scheme', async () => {
    const flight = randomUUID();
    await lock(flight);
    const legacy = `seat-lock:${flight}:${randomUUID()}`;
    await redis.set(legacy, 'session', 'EX', 60);
    created.push(legacy);

    expect((await adapter.countActiveLocks([flight])).get(flight)).toBe(1);
  });

  it('ignores locks whose TTL expired', async () => {
    const flight = randomUUID();
    await lock(flight);
    await lock(flight, 30);
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect((await adapter.countActiveLocks([flight])).get(flight)).toBe(1);
  });

  it('counts repeated ids once and skips Redis for an empty list', async () => {
    const flight = randomUUID();
    await lock(flight);
    const counts = await adapter.countActiveLocks([flight, flight]);
    expect(counts.size).toBe(1);
    expect(counts.get(flight)).toBe(1);

    const spy = jest.spyOn(redis, 'pipeline');
    expect((await adapter.countActiveLocks([])).size).toBe(0);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('reports an unreachable Redis as SeatLockUnavailableError', async () => {
    const down = new Redis('redis://127.0.0.1:1', {
      lazyConnect: true,
      maxRetriesPerRequest: 0,
      retryStrategy: () => null,
    });
    down.on('error', () => undefined);
    try {
      await expect(
        new RedisSeatLockAdapter(down).countActiveLocks([randomUUID()]),
      ).rejects.toBeInstanceOf(SeatLockUnavailableError);
    } finally {
      down.disconnect();
    }
  });
});
