import type { DataSourceOptions } from 'typeorm';
import { MIGRATIONS } from '../../database/migrations';

/** Shared by the Nest app, the migration CLI, the seed and the tests. */
export function buildTypeOrmOptions(url: string): DataSourceOptions {
  return {
    type: 'postgres',
    url,
    synchronize: false,
    migrationsRun: false,
    migrations: MIGRATIONS,
    logging: ['error'],
  };
}
