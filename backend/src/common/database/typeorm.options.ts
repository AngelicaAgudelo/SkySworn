import { join } from 'node:path';
import type { DataSourceOptions } from 'typeorm';

/** Opciones TypeORM compartidas por la app Nest y el CLI de migraciones. */
export function buildTypeOrmOptions(url: string): DataSourceOptions {
  return {
    type: 'postgres',
    url,
    // El esquema se gestiona solo con migraciones (T0.6).
    synchronize: false,
    migrationsRun: false,
    migrations: [join(__dirname, '..', '..', 'database', 'migrations', '*.{ts,js}')],
    logging: ['error'],
  };
}
