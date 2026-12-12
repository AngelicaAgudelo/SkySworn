import type { DataSource } from 'typeorm';
import type Redis from 'ioredis';
import { HealthService } from './health.service';

function build(opts: { pg?: () => Promise<unknown>; redis?: () => Promise<unknown> }) {
  const dataSource = {
    query: jest.fn(opts.pg ?? (async () => [{ '?column?': 1 }])),
  } as unknown as DataSource;
  const redis = { ping: jest.fn(opts.redis ?? (async () => 'PONG')) } as unknown as Redis;
  return new HealthService(dataSource, redis, 50);
}

describe('HealthService', () => {
  it('reports ok when Postgres and Redis respond', async () => {
    await expect(build({}).check()).resolves.toEqual({ status: 'ok', postgres: 'up', redis: 'up' });
  });

  it('reports postgres down when the query fails', async () => {
    const service = build({ pg: async () => Promise.reject(new Error('ECONNREFUSED')) });
    await expect(service.check()).resolves.toEqual({
      status: 'error',
      postgres: 'down',
      redis: 'up',
    });
  });

  it('reports redis down when the ping fails', async () => {
    const service = build({ redis: async () => Promise.reject(new Error('Connection is closed')) });
    await expect(service.check()).resolves.toEqual({
      status: 'error',
      postgres: 'up',
      redis: 'down',
    });
  });

  it('reports down when a dependency does not answer within the timeout', async () => {
    const service = build({ redis: () => new Promise(() => undefined) });
    await expect(service.check()).resolves.toEqual({
      status: 'error',
      postgres: 'up',
      redis: 'down',
    });
  });
});
