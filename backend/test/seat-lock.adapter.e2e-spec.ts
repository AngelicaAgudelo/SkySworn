import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { RedisSeatLockAdapter } from '../src/seats/adapters/redis-seat-lock.adapter';
import { SeatLockUnavailableError } from '../src/seats/seat-lock.errors';
import { lockKey } from '../src/seats/seat-lock.keys';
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

  describe('getFlightLocks', () => {
    async function putLock(flightId: string, value: string, ttlMs = 60_000) {
      const seatId = randomUUID();
      const key = lockKey(flightId, seatId);
      await redis.set(key, value, 'PX', ttlMs);
      created.push(key);
      return seatId;
    }

    function lockValue(sessionId: string, expiresInMs: number) {
      const expiresAt = new Date(Date.now() + expiresInMs).toISOString();
      return { value: JSON.stringify({ sessionId, expiresAt }), expiresAt };
    }

    it('returns every active lock of the flight with its seat, holder and expiry', async () => {
      const flight = randomUUID();
      const [s1, s2] = [randomUUID(), randomUUID()];
      const first = lockValue(s1, 60_000);
      const second = lockValue(s2, 90_000);
      const seatA = await putLock(flight, first.value);
      const seatB = await putLock(flight, second.value);
      await putLock(randomUUID(), lockValue(randomUUID(), 60_000).value);

      const locks = await adapter.getFlightLocks(flight);

      expect(locks).toHaveLength(2);
      expect(locks).toEqual(
        expect.arrayContaining([
          { seatId: seatA, sessionId: s1, expiresAt: first.expiresAt },
          { seatId: seatB, sessionId: s2, expiresAt: second.expiresAt },
        ]),
      );
    });

    it('reads more than one SCAN page', async () => {
      const flight = randomUUID();
      for (let i = 0; i < 230; i += 1) {
        await putLock(flight, lockValue(randomUUID(), 60_000).value);
      }
      expect(await adapter.getFlightLocks(flight)).toHaveLength(230);
    });

    it('drops locks whose expiresAt already passed, even if the key still lives (Q10)', async () => {
      const flight = randomUUID();
      const live = await putLock(flight, lockValue(randomUUID(), 60_000).value);
      await putLock(flight, lockValue(randomUUID(), -1).value);

      expect((await adapter.getFlightLocks(flight)).map((l) => l.seatId)).toEqual([live]);
    });

    it('drops values that do not follow the contract', async () => {
      const flight = randomUUID();
      const live = await putLock(flight, lockValue(randomUUID(), 60_000).value);
      await putLock(flight, 'not-json');
      await putLock(flight, JSON.stringify({ sessionId: 42, expiresAt: 'soon' }));
      await putLock(flight, JSON.stringify({ sessionId: randomUUID() }));

      expect((await adapter.getFlightLocks(flight)).map((l) => l.seatId)).toEqual([live]);
    });

    it('returns an empty list for a flight without locks', async () => {
      expect(await adapter.getFlightLocks(randomUUID())).toEqual([]);
    });
  });

  it('reports an unreachable Redis as SeatLockUnavailableError', async () => {
    const down = new Redis('redis://127.0.0.1:1', {
      lazyConnect: true,
      maxRetriesPerRequest: 0,
      retryStrategy: () => null,
    });
    down.on('error', () => undefined);
    try {
      const unreachable = new RedisSeatLockAdapter(down);
      await expect(unreachable.countActiveLocks([randomUUID()])).rejects.toBeInstanceOf(
        SeatLockUnavailableError,
      );
      await expect(unreachable.getFlightLocks(randomUUID())).rejects.toBeInstanceOf(
        SeatLockUnavailableError,
      );
    } finally {
      down.disconnect();
    }
  });
});
