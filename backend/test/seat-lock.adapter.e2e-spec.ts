import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { RedisSeatLockAdapter } from '../src/seats/adapters/redis-seat-lock.adapter';
import { seatLockKey } from '../src/seats/seat-lock.keys';

/** Integración contra el Redis real de pruebas (docker-compose.test.yml). */
describe('RedisSeatLockAdapter (integración)', () => {
  let redis: Redis;
  let adapter: RedisSeatLockAdapter;
  const created: string[] = [];

  async function lock(flightId: string, seatId: string, ttlMs = 60_000) {
    const key = seatLockKey(flightId, seatId);
    created.push(key);
    await redis.set(key, 'session', 'PX', ttlMs);
  }

  beforeAll(() => {
    redis = new Redis(process.env.REDIS_URL as string, { maxRetriesPerRequest: 1 });
    adapter = new RedisSeatLockAdapter(redis);
  });

  afterAll(async () => {
    if (created.length > 0) await redis.del(...created);
    await redis.quit();
  });

  it('cuenta los bloqueos por vuelo con varias llaves y vuelos', async () => {
    const [a, b, c] = [randomUUID(), randomUUID(), randomUUID()];
    // > 1 página de SCAN para el vuelo A.
    for (let i = 0; i < 250; i += 1) await lock(a, `seat-${i}`);
    await lock(b, 'seat-1');
    await lock(b, 'seat-2');
    // Llave con otro formato que no debe contarse.
    await redis.set(`seat-lock-other:${c}:x`, '1', 'EX', 60);
    created.push(`seat-lock-other:${c}:x`);

    const counts = await adapter.countActiveLocks([a, b, c]);
    expect(counts.get(a)).toBe(250);
    expect(counts.get(b)).toBe(2);
    expect(counts.get(c)).toBe(0);
  });

  it('no cuenta bloqueos con TTL vencido', async () => {
    const flight = randomUUID();
    await lock(flight, 'vigente');
    await lock(flight, 'vencido', 30);
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect((await adapter.countActiveLocks([flight])).get(flight)).toBe(1);
  });

  it('ids repetidos se cuentan una sola vez y una lista vacía no consulta Redis', async () => {
    const flight = randomUUID();
    await lock(flight, 'x');
    const counts = await adapter.countActiveLocks([flight, flight]);
    expect(counts.size).toBe(1);
    expect(counts.get(flight)).toBe(1);

    const spy = jest.spyOn(redis, 'pipeline');
    expect((await adapter.countActiveLocks([])).size).toBe(0);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
