import {
  ArgumentsHost,
  BadRequestException,
  HttpException,
  HttpStatus,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { SeatLockUnavailableError } from '../../seats/seat-lock.errors';
import { AllExceptionsFilter } from './all-exceptions.filter';

function createHost() {
  const json = jest.fn();
  const status = jest.fn().mockReturnValue({ json });
  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: () => ({ method: 'GET', url: '/api/x' }),
    }),
  } as unknown as ArgumentsHost;
  return { host, status, json };
}

describe('AllExceptionsFilter', () => {
  const filter = new AllExceptionsFilter();

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('answers an unhandled error with a generic 500 without stack, SQL or secrets', () => {
    const { host, status, json } = createHost();
    filter.catch(
      new Error('relation "flights" does not exist — password authentication failed'),
      host,
    );
    expect(status).toHaveBeenCalledWith(500);
    const body = json.mock.calls[0][0];
    expect(body).toEqual({
      statusCode: 500,
      error: 'Internal Server Error',
      message: 'Error interno',
      errors: [],
    });
    const serialized = JSON.stringify(body);
    expect(serialized).not.toMatch(/stack|relation|password/i);
  });

  it('logs the unhandled error internally', () => {
    const { host } = createHost();
    filter.catch(new Error('boom'), host);
    expect(Logger.prototype.error).toHaveBeenCalled();
  });

  it('keeps the semantic status and the per-field validation errors', () => {
    const { host, status, json } = createHost();
    const errors = [{ field: 'origin', message: 'Código IATA inválido' }];
    filter.catch(
      new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        message: 'Parámetros inválidos',
        errors,
      }),
      host,
    );
    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith({
      statusCode: 400,
      error: 'Bad Request',
      message: 'Parámetros inválidos',
      errors,
    });
  });

  it('normalizes an HttpException with a plain message', () => {
    const { host, status, json } = createHost();
    filter.catch(new NotFoundException('Vuelo no encontrado'), host);
    expect(status).toHaveBeenCalledWith(404);
    expect(json).toHaveBeenCalledWith({
      statusCode: 404,
      error: 'Not Found',
      message: 'Vuelo no encontrado',
      errors: [],
    });
  });

  it('normalizes an HttpException with a string response', () => {
    const { host, json } = createHost();
    filter.catch(new HttpException('Conflicto', HttpStatus.CONFLICT), host);
    expect(json).toHaveBeenCalledWith({
      statusCode: 409,
      error: 'Conflict',
      message: 'Conflicto',
      errors: [],
    });
  });

  it('maps the throttler 429 to a clear message', () => {
    const { host, status, json } = createHost();
    filter.catch(new ThrottlerException(), host);
    expect(status).toHaveBeenCalledWith(429);
    expect(json.mock.calls[0][0]).toMatchObject({
      statusCode: 429,
      error: 'Too Many Requests',
      message: 'Demasiadas solicitudes, intenta de nuevo en un momento',
    });
  });

  it('never exposes details of a 5xx HttpException', () => {
    const { host, json } = createHost();
    filter.catch(new HttpException('SELECT * FROM flights failed', 502), host);
    expect(JSON.stringify(json.mock.calls[0][0])).not.toContain('SELECT');
  });

  it('answers an unavailable lock store with 503 and a controlled message (A4)', () => {
    const { host, status, json } = createHost();
    const cause = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:6379'), {
      code: 'ECONNREFUSED',
    });
    filter.catch(new SeatLockUnavailableError(cause), host);
    expect(status).toHaveBeenCalledWith(503);
    expect(json).toHaveBeenCalledWith({
      statusCode: 503,
      error: 'Service Unavailable',
      message: 'Servicio no disponible temporalmente, intenta de nuevo en un momento',
      errors: [],
    });
    expect(Logger.prototype.error).toHaveBeenCalledWith(
      expect.stringContaining('503'),
      expect.stringContaining('ECONNREFUSED'),
    );
  });
});
