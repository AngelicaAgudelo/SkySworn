import {
  ArgumentsHost,
  BadRequestException,
  HttpException,
  HttpStatus,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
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

  it('un error no controlado responde 500 genérico sin stack, SQL ni secretos', () => {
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

  it('registra internamente el error no controlado', () => {
    const { host } = createHost();
    filter.catch(new Error('boom'), host);
    expect(Logger.prototype.error).toHaveBeenCalled();
  });

  it('conserva el código semántico y los errores por campo de la validación', () => {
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

  it('normaliza HttpException con mensaje simple', () => {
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

  it('normaliza HttpException con respuesta de texto', () => {
    const { host, json } = createHost();
    filter.catch(new HttpException('Conflicto', HttpStatus.CONFLICT), host);
    expect(json).toHaveBeenCalledWith({
      statusCode: 409,
      error: 'Conflict',
      message: 'Conflicto',
      errors: [],
    });
  });

  it('traduce el 429 del throttler a un mensaje claro', () => {
    const { host, status, json } = createHost();
    filter.catch(new ThrottlerException(), host);
    expect(status).toHaveBeenCalledWith(429);
    expect(json.mock.calls[0][0]).toMatchObject({
      statusCode: 429,
      error: 'Too Many Requests',
      message: 'Demasiadas solicitudes, intenta de nuevo en un momento',
    });
  });

  it('nunca expone detalles de un HttpException 5xx', () => {
    const { host, json } = createHost();
    filter.catch(new HttpException('SELECT * FROM flights failed', 502), host);
    expect(JSON.stringify(json.mock.calls[0][0])).not.toContain('SELECT');
  });
});
