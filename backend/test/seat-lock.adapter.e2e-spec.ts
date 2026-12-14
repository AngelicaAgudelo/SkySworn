import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { RedisSeatLockAdapter } from '../src/seats/adapters/redis-seat-lock.adapter';
import { SeatLockUnavailableError } from '../src/seats/seat-lock.errors';
import {
  EXPIRATIONS_KEY,
  expirationMember,
  HOLDERS_KEY,
  lockKey,
  sessionLocksKey,
} from '../src/seats/seat-lock.keys';
import { putSeatLock } from './support/flights.fixtures';

describe('RedisSeatLockAdapter (integration)', () => {
  let redis: Redis;
  let adapter: RedisSeatLockAdapter;
  const created: string[] = [];

  async function lock(flightId: string, ttlMs?: number) {
    created.push(await putSeatLock(redis, flightId, { ttlMs }));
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
      if (ours.length > 0) {
        await redis.zrem(EXPIRATIONS_KEY, ...ours);
        await redis.hdel(HOLDERS_KEY, ...ours);
      }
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
      expect(await redis.hget(HOLDERS_KEY, expirationMember(flightId, seatId))).toBe(sessionId);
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
      expect(await redis.hget(HOLDERS_KEY, expirationMember(flightId, seatId))).toBe(owner);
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

  describe('releaseLock (spec §6)', () => {
    const flightId = randomUUID();

    async function acquire(seatId: string, sessionId: string, ttlSeconds = 300) {
      created.push(lockKey(flightId, seatId), sessionLocksKey(flightId, sessionId));
      const result = await adapter.acquireLock({
        flightId,
        seatId,
        sessionId,
        maxSeats: 6,
        ttlSeconds,
      });
      expect(result.outcome).toBe('ACQUIRED');
    }

    const release = (seatId: string, sessionId: string) =>
      adapter.releaseLock({ flightId, seatId, sessionId });

    const score = (seatId: string) =>
      redis.zscore(EXPIRATIONS_KEY, expirationMember(flightId, seatId));

    afterAll(async () => {
      const members = await redis.zrange(EXPIRATIONS_KEY, 0, -1);
      const ours = members.filter((m) => m.startsWith(`${flightId}:`));
      if (ours.length > 0) {
        await redis.zrem(EXPIRATIONS_KEY, ...ours);
        await redis.hdel(HOLDERS_KEY, ...ours);
      }
    });

    it('removes the lock, its session index member and its expirations member', async () => {
      const [seatId, kept, sessionId] = [randomUUID(), randomUUID(), randomUUID()];
      await acquire(seatId, sessionId);
      await acquire(kept, sessionId);

      expect(await release(seatId, sessionId)).toBe('RELEASED');

      expect(await redis.exists(lockKey(flightId, seatId))).toBe(0);
      expect(await redis.smembers(sessionLocksKey(flightId, sessionId))).toEqual([kept]);
      expect(await score(seatId)).toBeNull();
      expect(await redis.hexists(HOLDERS_KEY, expirationMember(flightId, seatId))).toBe(0);
      expect(await redis.exists(lockKey(flightId, kept))).toBe(1);
      expect(await score(kept)).not.toBeNull();
      expect(await redis.hget(HOLDERS_KEY, expirationMember(flightId, kept))).toBe(sessionId);
    });

    it('drops the session index once its last seat is released', async () => {
      const [seatId, sessionId] = [randomUUID(), randomUUID()];
      await acquire(seatId, sessionId);

      expect(await release(seatId, sessionId)).toBe('RELEASED');

      expect(await redis.exists(sessionLocksKey(flightId, sessionId))).toBe(0);
    });

    it('refuses another session and leaves the lock and both indexes intact', async () => {
      const [seatId, owner, other] = [randomUUID(), randomUUID(), randomUUID()];
      await acquire(seatId, owner);
      const value = await redis.get(lockKey(flightId, seatId));
      const ttl = await redis.ttl(lockKey(flightId, seatId));
      const before = await score(seatId);

      expect(await release(seatId, other)).toBe('NOT_OWNER');

      expect(await redis.hget(HOLDERS_KEY, expirationMember(flightId, seatId))).toBe(owner);

      expect(await redis.get(lockKey(flightId, seatId))).toBe(value);
      expect(await redis.ttl(lockKey(flightId, seatId))).toBeLessThanOrEqual(ttl);
      expect(await redis.ttl(lockKey(flightId, seatId))).toBeGreaterThan(ttl - 2);
      expect(await redis.smembers(sessionLocksKey(flightId, owner))).toEqual([seatId]);
      expect(await score(seatId)).toBe(before);
    });

    it('reports a seat without a lock as NOT_FOUND', async () => {
      expect(await release(randomUUID(), randomUUID())).toBe('NOT_FOUND');
    });

    it('leaves the expirations member of an expired lock to the worker (A3)', async () => {
      const [seatId, sessionId] = [randomUUID(), randomUUID()];
      await acquire(seatId, sessionId, 1);
      const before = await score(seatId);
      await new Promise((resolve) => setTimeout(resolve, 1100));

      expect(await release(seatId, sessionId)).toBe('NOT_FOUND');

      expect(await score(seatId)).toBe(before);
      expect(await redis.hget(HOLDERS_KEY, expirationMember(flightId, seatId))).toBe(sessionId);
    });

    it('lets another session lock the seat right after the release', async () => {
      const [seatId, owner, next] = [randomUUID(), randomUUID(), randomUUID()];
      await acquire(seatId, owner);
      await release(seatId, owner);

      await acquire(seatId, next);

      expect(JSON.parse((await redis.get(lockKey(flightId, seatId))) as string)).toMatchObject({
        sessionId: next,
      });
    });

    it('releases once when the owner sends the same release twice at the same time', async () => {
      const [seatId, sessionId] = [randomUUID(), randomUUID()];
      await acquire(seatId, sessionId);

      const outcomes = await Promise.all([release(seatId, sessionId), release(seatId, sessionId)]);

      expect(outcomes.sort()).toEqual(['NOT_FOUND', 'RELEASED']);
    });
  });

  describe('claimExpiredLocks (D1, D2)', () => {
    const TTL_MS = 1000;
    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const claimedMembers: string[] = [];

    async function acquire(flightId: string, seatId: string, sessionId: string, ttlSeconds = 1) {
      created.push(lockKey(flightId, seatId), sessionLocksKey(flightId, sessionId));
      claimedMembers.push(expirationMember(flightId, seatId));
      const result = await adapter.acquireLock({
        flightId,
        seatId,
        sessionId,
        maxSeats: 6,
        ttlSeconds,
      });
      expect(result.outcome).toBe('ACQUIRED');
    }

    /** Claims every expired entry, whatever test left it, and returns only this flight's. */
    async function claimAll(flightId: string, limit = 100) {
      const ours: string[] = [];
      for (let more = true; more;) {
        const { claimed, hasMore } = await adapter.claimExpiredLocks(limit);
        ours.push(...claimed.filter((c) => c.flightId === flightId).map((c) => c.seatId));
        more = hasMore;
      }
      return ours;
    }

    const member = expirationMember;

    afterEach(async () => {
      await claimAll(randomUUID());
    });

    afterAll(async () => {
      if (claimedMembers.length > 0) {
        await redis.zrem(EXPIRATIONS_KEY, ...claimedMembers);
        await redis.hdel(HOLDERS_KEY, ...claimedMembers);
      }
    });

    it('claims an expired lock once and removes it from every index', async () => {
      const [flightId, seatId, sessionId] = [randomUUID(), randomUUID(), randomUUID()];
      const kept = randomUUID();
      await acquire(flightId, seatId, sessionId);
      await acquire(flightId, kept, sessionId, 300);
      await sleep(TTL_MS + 100);

      expect(await claimAll(flightId)).toEqual([seatId]);

      expect(await redis.zscore(EXPIRATIONS_KEY, member(flightId, seatId))).toBeNull();
      expect(await redis.hexists(HOLDERS_KEY, member(flightId, seatId))).toBe(0);
      expect(await redis.smembers(sessionLocksKey(flightId, sessionId))).toEqual([kept]);
      expect(await redis.exists(lockKey(flightId, kept))).toBe(1);
      expect(await redis.zscore(EXPIRATIONS_KEY, member(flightId, kept))).not.toBeNull();
      expect(await redis.hget(HOLDERS_KEY, member(flightId, kept))).toBe(sessionId);
      expect(await claimAll(flightId)).toEqual([]);
    });

    it('never claims a lock that has not expired', async () => {
      const [flightId, seatId, sessionId] = [randomUUID(), randomUUID(), randomUUID()];
      await acquire(flightId, seatId, sessionId, 300);

      expect(await claimAll(flightId)).toEqual([]);
      expect(await redis.zscore(EXPIRATIONS_KEY, member(flightId, seatId))).not.toBeNull();
    });

    it('leaves a seat another session locked again after the expiry', async () => {
      const [flightId, seatId] = [randomUUID(), randomUUID()];
      const [first, second] = [randomUUID(), randomUUID()];
      await acquire(flightId, seatId, first);
      await sleep(TTL_MS + 100);
      await acquire(flightId, seatId, second, 300);

      expect(await claimAll(flightId)).toEqual([]);

      expect(JSON.parse((await redis.get(lockKey(flightId, seatId))) as string)).toMatchObject({
        sessionId: second,
      });
      expect(await redis.smembers(sessionLocksKey(flightId, second))).toEqual([seatId]);
      expect(await redis.hget(HOLDERS_KEY, member(flightId, seatId))).toBe(second);
      expect(await redis.zscore(EXPIRATIONS_KEY, member(flightId, seatId))).not.toBeNull();
    });

    it('keeps an entry whose score says expired while its lock is still alive, and moves it to the lock expiry', async () => {
      const [flightId, seatId, sessionId] = [randomUUID(), randomUUID(), randomUUID()];
      await acquire(flightId, seatId, sessionId, 300);
      await redis.zadd(EXPIRATIONS_KEY, Date.now() - 1000, member(flightId, seatId));

      expect(await claimAll(flightId)).toEqual([]);

      expect(await redis.exists(lockKey(flightId, seatId))).toBe(1);
      expect(await redis.hget(HOLDERS_KEY, member(flightId, seatId))).toBe(sessionId);
      const score = Number(await redis.zscore(EXPIRATIONS_KEY, member(flightId, seatId)));
      expect(score).toBeGreaterThan(Date.now() + 290_000);
    });

    it('hands each expired lock to exactly one of several sweeps running at the same time', async () => {
      const flightId = randomUUID();
      const seatIds = Array.from({ length: 20 }, () => randomUUID());
      for (const seatId of seatIds) await acquire(flightId, seatId, randomUUID());
      await sleep(TTL_MS + 100);

      const results = await Promise.all(
        Array.from({ length: 5 }, () => adapter.claimExpiredLocks(4)),
      );
      const rest = await claimAll(flightId);

      const claimed = [
        ...results
          .flatMap((r) => r.claimed.filter((c) => c.flightId === flightId))
          .map((c) => c.seatId),
        ...rest,
      ];
      expect(claimed).toHaveLength(seatIds.length);
      expect(new Set(claimed)).toEqual(new Set(seatIds));
    });

    it('claims at most `limit` entries per call and says when more may be waiting', async () => {
      const flightId = randomUUID();
      await claimAll(flightId);
      const seatIds = [randomUUID(), randomUUID(), randomUUID()];
      for (const seatId of seatIds) await acquire(flightId, seatId, randomUUID());
      await sleep(TTL_MS + 100);

      const first = await adapter.claimExpiredLocks(2);
      const second = await adapter.claimExpiredLocks(2);

      expect(first.claimed).toHaveLength(2);
      expect(first.hasMore).toBe(true);
      expect(second.claimed).toHaveLength(1);
      expect(second.hasMore).toBe(false);
      expect(new Set([...first.claimed, ...second.claimed].map((c) => c.seatId))).toEqual(
        new Set(seatIds),
      );
      expect(first.claimed[0]).toEqual({ flightId, seatId: expect.any(String) });
    });

    it('drops the session index once its last seat expired and was claimed', async () => {
      const [flightId, seatId, sessionId] = [randomUUID(), randomUUID(), randomUUID()];
      await acquire(flightId, seatId, sessionId);
      // The session index key outlives the lock by up to a second: check it while it exists.
      await redis.pexpire(sessionLocksKey(flightId, sessionId), 60_000);
      await sleep(TTL_MS + 100);

      expect(await claimAll(flightId)).toEqual([seatId]);
      expect(await redis.exists(sessionLocksKey(flightId, sessionId))).toBe(0);
    });
  });

  describe('verifyOwnership and releaseBookedLocks (HU3 T2.4, Q6)', () => {
    const flightId = randomUUID();

    async function acquire(seatId: string, sessionId: string) {
      created.push(lockKey(flightId, seatId), sessionLocksKey(flightId, sessionId));
      const result = await adapter.acquireLock({
        flightId,
        seatId,
        sessionId,
        maxSeats: 6,
        ttlSeconds: 300,
      });
      expect(result.outcome).toBe('ACQUIRED');
    }

    const member = (seatId: string) => expirationMember(flightId, seatId);

    afterAll(async () => {
      const ours = (await redis.zrange(EXPIRATIONS_KEY, 0, -1)).filter((m) =>
        m.startsWith(`${flightId}:`),
      );
      if (ours.length > 0) {
        await redis.zrem(EXPIRATIONS_KEY, ...ours);
        await redis.hdel(HOLDERS_KEY, ...ours);
      }
    });

    it('returns the seats the session does not hold: missing, foreign or corrupt locks', async () => {
      const [mine, missing, foreign, corrupt] = [
        randomUUID(),
        randomUUID(),
        randomUUID(),
        randomUUID(),
      ];
      const sessionId = randomUUID();
      await acquire(mine, sessionId);
      await acquire(foreign, randomUUID());
      await redis.set(lockKey(flightId, corrupt), 'not json', 'EX', 60);
      created.push(lockKey(flightId, corrupt));

      expect(await adapter.verifyOwnership(flightId, sessionId, [mine])).toEqual([]);
      expect(
        await adapter.verifyOwnership(flightId, sessionId, [mine, missing, foreign, corrupt]),
      ).toEqual([missing, foreign, corrupt]);
    });

    it('releases only the booked seats of the session, with every index entry', async () => {
      const [bookedA, bookedB, kept] = [randomUUID(), randomUUID(), randomUUID()];
      const sessionId = randomUUID();
      for (const seatId of [bookedA, bookedB, kept]) await acquire(seatId, sessionId);

      await adapter.releaseBookedLocks(flightId, sessionId, [bookedA, bookedB]);

      for (const seatId of [bookedA, bookedB]) {
        expect(await redis.exists(lockKey(flightId, seatId))).toBe(0);
        expect(await redis.zscore(EXPIRATIONS_KEY, member(seatId))).toBeNull();
        expect(await redis.hget(HOLDERS_KEY, member(seatId))).toBeNull();
      }
      expect(await redis.exists(lockKey(flightId, kept))).toBe(1);
      expect(await redis.smembers(sessionLocksKey(flightId, sessionId))).toEqual([kept]);
      expect(await redis.hget(HOLDERS_KEY, member(kept))).toBe(sessionId);
    });

    it('never touches a lock another session took in the meantime (Q6)', async () => {
      const seatId = randomUUID();
      const [buyer, other] = [randomUUID(), randomUUID()];
      await acquire(seatId, other);
      await redis.sadd(sessionLocksKey(flightId, buyer), seatId);

      await adapter.releaseBookedLocks(flightId, buyer, [seatId]);

      expect(JSON.parse((await redis.get(lockKey(flightId, seatId))) as string).sessionId).toBe(
        other,
      );
      expect(await redis.zscore(EXPIRATIONS_KEY, member(seatId))).not.toBeNull();
      expect(await redis.hget(HOLDERS_KEY, member(seatId))).toBe(other);
      expect(await redis.smembers(sessionLocksKey(flightId, buyer))).toEqual([]);
    });

    it('drops the index entries of a booked lock whose key already expired', async () => {
      const seatId = randomUUID();
      const sessionId = randomUUID();
      await acquire(seatId, sessionId);
      await redis.del(lockKey(flightId, seatId));

      await adapter.releaseBookedLocks(flightId, sessionId, [seatId]);

      expect(await redis.zscore(EXPIRATIONS_KEY, member(seatId))).toBeNull();
      expect(await redis.hget(HOLDERS_KEY, member(seatId))).toBeNull();
      expect(await redis.exists(sessionLocksKey(flightId, sessionId))).toBe(0);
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
      await expect(
        unreachable.releaseLock({
          flightId: randomUUID(),
          seatId: randomUUID(),
          sessionId: randomUUID(),
        }),
      ).rejects.toBeInstanceOf(SeatLockUnavailableError);
      await expect(unreachable.claimExpiredLocks(10)).rejects.toBeInstanceOf(
        SeatLockUnavailableError,
      );
      await expect(
        unreachable.verifyOwnership(randomUUID(), randomUUID(), [randomUUID()]),
      ).rejects.toBeInstanceOf(SeatLockUnavailableError);
      await expect(
        unreachable.releaseBookedLocks(randomUUID(), randomUUID(), [randomUUID()]),
      ).rejects.toBeInstanceOf(SeatLockUnavailableError);
    } finally {
      down.disconnect();
    }
  });
});
