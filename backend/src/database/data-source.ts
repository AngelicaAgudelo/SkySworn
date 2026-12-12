import 'reflect-metadata';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { buildTypeOrmOptions } from '../common/database/typeorm.options';

// CLI de TypeORM (npm run migration:run -w backend): carga el .env de la raíz si existe.
for (const file of [
  join(__dirname, '..', '..', '.env'),
  join(__dirname, '..', '..', '..', '.env'),
]) {
  try {
    process.loadEnvFile(file);
    break;
  } catch {
    // archivo inexistente: se intenta el siguiente / se usan las variables del proceso
  }
}

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL no está definida');
}

export default new DataSource({
  ...buildTypeOrmOptions(process.env.DATABASE_URL),
  entities: [join(__dirname, '..', '**', '*.entity.{ts,js}')],
});
