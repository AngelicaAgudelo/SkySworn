import 'reflect-metadata';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { buildTypeOrmOptions } from '../common/database/typeorm.options';
import { ENTITIES } from './entities';

// Used by the TypeORM CLI and the seed: loads the root .env when present.
for (const file of [
  join(__dirname, '..', '..', '.env'),
  join(__dirname, '..', '..', '..', '.env'),
]) {
  try {
    process.loadEnvFile(file);
    break;
  } catch {
    // Missing file: try the next one, then fall back to the process environment.
  }
}

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is not defined');
}

export default new DataSource({
  ...buildTypeOrmOptions(process.env.DATABASE_URL),
  entities: ENTITIES,
});
