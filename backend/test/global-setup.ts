import { Client } from 'pg';
import Redis from 'ioredis';
import { DataSource } from 'typeorm';
import { buildTypeOrmOptions } from '../src/common/database/typeorm.options';
import { applyTestEnv } from './test-env';

const TIMEOUT_MS = 30_000;

async function waitFor(name: string, probe: () => Promise<void>): Promise<void> {
  const deadline = Date.now() + TIMEOUT_MS;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      await probe();
      return;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  throw new Error(
    `${name} de pruebas no disponible tras ${TIMEOUT_MS / 1000}s. ` +
      `Ejecuta "npm run db:test:up" en la raíz. Último error: ${String(lastError)}`,
  );
}

/** Esquema limpio en cada ejecución: se borra todo y se aplican las migraciones reales. */
async function migrateFreshDatabase(): Promise<void> {
  const dataSource = new DataSource(buildTypeOrmOptions(process.env.DATABASE_URL as string));
  await dataSource.initialize();
  try {
    await dataSource.dropDatabase();
    await dataSource.runMigrations({ transaction: 'all' });
  } finally {
    await dataSource.destroy();
  }
}

export default async function globalSetup(): Promise<void> {
  applyTestEnv();
  await waitFor('Postgres', async () => {
    const client = new Client({ connectionString: process.env.DATABASE_URL });
    try {
      await client.connect();
      await client.query('SELECT 1');
    } finally {
      await client.end().catch(() => undefined);
    }
  });
  await migrateFreshDatabase();
  await waitFor('Redis', async () => {
    const redis = new Redis(process.env.REDIS_URL as string, {
      lazyConnect: true,
      maxRetriesPerRequest: 0,
      retryStrategy: () => null,
    });
    try {
      await redis.connect();
      await redis.ping();
    } finally {
      redis.disconnect();
    }
  });
}
