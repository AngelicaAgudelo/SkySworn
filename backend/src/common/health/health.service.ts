import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import type Redis from 'ioredis';
import type { DependencyState, HealthResponse } from '@skysworn/shared';
import { REDIS_CLIENT } from '../redis/redis.constants';

export const HEALTH_TIMEOUT_MS = 'HEALTH_TIMEOUT_MS';

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

@Injectable()
export class HealthService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Optional() @Inject(HEALTH_TIMEOUT_MS) private readonly timeoutMs: number = 1_500,
  ) {}

  async check(): Promise<HealthResponse> {
    const [postgres, redis] = await Promise.all([
      this.probe(() => this.dataSource.query('SELECT 1')),
      this.probe(() => this.redis.ping()),
    ]);
    return { status: postgres === 'up' && redis === 'up' ? 'ok' : 'error', postgres, redis };
  }

  private async probe(fn: () => Promise<unknown>): Promise<DependencyState> {
    try {
      await withTimeout(fn(), this.timeoutMs);
      return 'up';
    } catch {
      return 'down';
    }
  }
}
