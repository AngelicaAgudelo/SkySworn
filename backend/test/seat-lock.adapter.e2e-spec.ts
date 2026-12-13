import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { RedisSeatLockAdapter } from '../src/seats/adapters/redis-seat-lock.adapter';
import { SeatLockUnavailableError } from '../src/seats/seat-lock.errors';
import {
  EXPIRATIONS_KEY,
  expirationMember,
  lockKey,
  sessionLocksKey,
} from '../src/seats/seat-lock.keys';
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

  describe('acquireLock (Q4, Q9)', () => {
    const TTL = 300;
    const flightId = randomUUID();

    function request(seatId: string, sessionId: string, maxSeats = 6, ttlSeconds = TTL) {
      created.push(lockKey(flightId, seatId), sessionLocksKey(flightId, sessionId));
      return adapter.acquireLock({ flightId, seatId, sessionId, maxSeats, ttlSeconds });
    }

    afterAll(async () => {
      const members = await redis.zrange(EXPIRATIONS_KEY, 0, -1);
      const ours = members.filter((m) => m.startsWith(`${flightId}:`));
      if (ours.length > 0) await redis.zrem(EXPIRATIONS_KEY, ...ours);
    });

    it('writes the lock, the session index and the expirations index with the Redis clock', async () => {
      const [seatId, sessionId] = [randomUUID(), randomUUID()];
      const before = Date.now();

      const result = await request(seatId, sessionId);

      expect(result.outcome).toBe('ACQUIRED');
      if (result.outcome !== 'ACQUIRED') return;
      const expiry = Date.parse(result.lock.expiresAt);
      expect(result.lock).toEqual({ seatId, sessionId, expiresAt: new Date(expiry).toISOString() });
      // Same host: the Redis clock and the Node clock agree within a second.
      expect(Math.abs(expiry - (before + TTL * 1000))).toBeLessThan(1000);

      const key = lockKey(flightId, seatId);
      expect(JSON.parse((await redis.get(key)) as string)).toEqual({
        sessionId,
        expiresAt: result.lock.expiresAt,
      });
      const ttl = await redis.ttl(key);
      expect(ttl).toBeGreaterThan(TTL - 2);
      expect(ttl).toBeLessThanOrEqual(TTL);
      expect(await redis.smembers(sessionLocksKey(flightId, sessionId))).toEqual([seatId]);
      expect(await redis.ttl(sessionLocksKey(flightId, sessionId))).toBeGreaterThan(TTL - 2);
      expect(Number(await redis.zscore(EXPIRATIONS_KEY, expirationMember(flightId, seatId)))).toBe(
        expiry,
      );
    });

    it('returns the lock the session already holds without renewing it', async () => {
      const [seatId, sessionId] = [randomUUID(), randomUUID()];
      const first = await request(seatId, sessionId);
      await new Promise((resolve) => setTimeout(resolve, 20));

      const again = await request(seatId, sessionId);

      expect(again.outcome).toBe('ALREADY_HELD');
      expect(again).toEqual({ ...first, outcome: 'ALREADY_HELD' });
      expect(await redis.smembers(sessionLocksKey(flightId, sessionId))).toEqual([seatId]);
    });

    it('rejects a seat held by another session and leaves its lock intact', async () => {
      const seatId = randomUUID();
      const [owner, other] = [randomUUID(), randomUUID()];
      await request(seatId, owner);
      const value = await redis.get(lockKey(flightId, seatId));

      expect(await request(seatId, other)).toEqual({ outcome: 'TAKEN' });
      expect(await redis.get(lockKey(flightId, seatId))).toBe(value);
      expect(await redis.exists(sessionLocksKey(flightId, other))).toBe(0);
    });

    it('stops at maxSeats and keeps the session index at the cap', async () => {
      const sessionId = randomUUID();
      expect((await request(randomUUID(), sessionId, 2)).outcome).toBe('ACQUIRED');
      expect((await request(randomUUID(), sessionId, 2)).outcome).toBe('ACQUIRED');

      const third = randomUUID();
      expect(await request(third, sessionId, 2)).toEqual({ outcome: 'LIMIT_REACHED' });
      expect(await redis.exists(lockKey(flightId, third))).toBe(0);
      expect(await redis.scard(sessionLocksKey(flightId, sessionId))).toBe(2);
    });

    it('frees the cap from members whose lock already expired', async () => {
      const sessionId = randomUUID();
      expect((await request(randomUUID(), sessionId, 1, 1)).outcome).toBe('ACQUIRED');
      await new Promise((resolve) => setTimeout(resolve, 1100));

      const next = randomUUID();
      expect((await request(next, sessionId, 1)).outcome).toBe('ACQUIRED');
      expect(await redis.smembers(sessionLocksKey(flightId, sessionId))).toEqual([next]);
    });

    it('lets exactly one of many concurrent sessions take the same seat', async () => {
      const seatId = randomUUID();
      const results = await Promise.all(
        Array.from({ length: 10 }, () => request(seatId, randomUUID())),
      );
      expect(results.filter((r) => r.outcome === 'ACQUIRED')).toHaveLength(1);
      expect(results.filter((r) => r.outcome === 'TAKEN')).toHaveLength(9);
    });
  });

  describe('getSessionLocks', () => {
    it('lists only the active locks of that session on that flight', async () => {
      const [flightId, sessionId] = [randomUUID(), randomUUID()];
      const lockFor = (flight: string, seatId: string, session: string) => {
        created.push(lockKey(flight, seatId), sessionLocksKey(flight, session));
        return adapter.acquireLock({
          flightId: flight,
          seatId,
          sessionId: session,
          maxSeats: 6,
          ttlSeconds: 60,
        });
      };
      const [a, b] = [randomUUID(), randomUUID()];
      const first = await lockFor(flightId, a, sessionId);
      const second = await lockFor(flightId, b, sessionId);
      await lockFor(flightId, randomUUID(), randomUUID());
      await lockFor(randomUUID(), randomUUID(), sessionId);

      const locks = await adapter.getSessionLocks(flightId, sessionId);

      expect(locks).toHaveLength(2);
      expect(locks).toEqual(
        expect.arrayContaining([
          first.outcome === 'ACQUIRED' ? first.lock : null,
          second.outcome === 'ACQUIRED' ? second.lock : null,
        ]),
      );
      expect(await adapter.getSessionLocks(flightId, randomUUID())).toEqual([]);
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
      await expect(
        unreachable.acquireLock({
          flightId: randomUUID(),
          seatId: randomUUID(),
          sessionId: randomUUID(),
          maxSeats: 6,
          ttlSeconds: 60,
        }),
      ).rejects.toBeInstanceOf(SeatLockUnavailableError);
      await expect(unreachable.getSessionLocks(randomUUID(), randomUUID())).rejects.toBeInstanceOf(
        SeatLockUnavailableError,
      );
    } finally {
      down.disconnect();
    }
  });
});
