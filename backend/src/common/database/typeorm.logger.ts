import { Logger } from '@nestjs/common';
import type { LoggerOptions, Logger as TypeOrmLogger } from 'typeorm';

/**
 * TypeORM's own loggers print a failed query with its parameters, which may hold a passenger's
 * document or a contact email (spec §6). This one keeps the SQL and the error only, and takes
 * the place of the `logging` option: `false` silences it.
 */
export class SafeTypeOrmLogger implements TypeOrmLogger {
  private readonly logger = new Logger('TypeORM');

  constructor(private readonly levels: LoggerOptions = ['error', 'warn']) {}

  private enabled(level: 'error' | 'warn'): boolean {
    const { levels } = this;
    return levels === true || levels === 'all' || (Array.isArray(levels) && levels.includes(level));
  }

  logQueryError(error: string | Error, query: string): void {
    if (!this.enabled('error')) return;
    const message = error instanceof Error ? error.message : error;
    this.logger.error(`Query failed: ${message} — ${query}`);
  }

  log(level: 'log' | 'info' | 'warn', message: unknown): void {
    if (level === 'warn' && this.enabled('warn')) this.logger.warn(String(message));
  }

  logQuery(): void {}

  logQuerySlow(): void {}

  logSchemaBuild(): void {}

  logMigration(): void {}
}
