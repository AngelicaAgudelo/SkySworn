import type { DataSourceOptions } from 'typeorm';
import { MIGRATIONS } from '../../database/migrations';

/** Opciones TypeORM compartidas por la app Nest, el CLI de migraciones, el seed y las pruebas. */
export function buildTypeOrmOptions(url: string): DataSourceOptions {
  return {
    type: 'postgres',
    url,
    // El esquema se gestiona solo con migraciones (T0.6).
    synchronize: false,
    migrationsRun: false,
    migrations: MIGRATIONS,
    logging: ['error'],
  };
}
