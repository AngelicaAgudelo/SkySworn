import { Logger } from '@nestjs/common';
import type { LoggerOptions, Logger as TypeOrmLogger } from 'typeorm';
import { SafeTypeOrmLogger } from './typeorm.logger';

describe('SafeTypeOrmLogger', () => {
  // Typed as TypeORM sees it: the driver passes the parameters too.
  const logger: TypeOrmLogger = new SafeTypeOrmLogger();
  let error: jest.SpyInstance;
  let warn: jest.SpyInstance;

  beforeEach(() => {
    error = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('logs a failed query and its error, never its parameters (spec §6)', () => {
    logger.logQueryError(
      new Error('duplicate key value violates unique constraint "uq_booking_items_seat_id"'),
      'INSERT INTO "booking_items"("passenger_document") VALUES ($1)',
      ['CC1029384756', 'ana@example.com'],
    );

    expect(error).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(error.mock.calls);
    expect(logged).toContain('INSERT INTO \\"booking_items\\"');
    expect(logged).toContain('uq_booking_items_seat_id');
    expect(logged).not.toContain('CC1029384756');
    expect(logged).not.toContain('ana@example.com');
  });

  it('accepts the error as a string', () => {
    logger.logQueryError('connection lost', 'SELECT 1');
    expect(error.mock.calls[0][0]).toBe('Query failed: connection lost — SELECT 1');
  });

  it('forwards warnings and drops every other kind of output', () => {
    logger.log('warn', 'pool is full');
    logger.log('info', 'connected');
    logger.log('log', 'ready');
    logger.logQuery('SELECT $1', ['secret']);
    logger.logQuerySlow(5_000, 'SELECT $1', ['secret']);
    logger.logSchemaBuild('CREATE TABLE');
    logger.logMigration('migration ran');

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith('pool is full');
    expect(error).not.toHaveBeenCalled();
  });

  it.each<[LoggerOptions, number, number]>([
    [false, 0, 0],
    [['error'], 1, 0],
    [['warn'], 0, 1],
    ['all', 1, 1],
    [true, 1, 1],
  ])('with logging %j logs %i errors and %i warnings', (levels, errors, warnings) => {
    const configured: TypeOrmLogger = new SafeTypeOrmLogger(levels);
    configured.logQueryError('boom', 'SELECT 1');
    configured.log('warn', 'slow');
    expect(error).toHaveBeenCalledTimes(errors);
    expect(warn).toHaveBeenCalledTimes(warnings);
  });
});
