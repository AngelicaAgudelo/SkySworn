import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { ApiErrorResponse, ApiFieldError } from '@skysworn/shared';

const STATUS_TEXT: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  409: 'Conflict',
  413: 'Payload Too Large',
  415: 'Unsupported Media Type',
  422: 'Unprocessable Entity',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
};

const DEFAULT_MESSAGES: Record<number, string> = {
  429: 'Demasiadas solicitudes, intenta de nuevo en un momento',
  500: 'Error interno',
  503: 'Servicio no disponible temporalmente, intenta de nuevo en un momento',
};

export function statusText(status: number): string {
  return STATUS_TEXT[status] ?? (status >= 500 ? 'Internal Server Error' : 'Error');
}

function isFieldErrorArray(value: unknown): value is ApiFieldError[] {
  return (
    Array.isArray(value) &&
    value.every((e) => typeof e?.field === 'string' && typeof e?.message === 'string')
  );
}

export function toErrorResponse(exception: unknown): ApiErrorResponse {
  if (!(exception instanceof HttpException)) {
    return { statusCode: 500, error: statusText(500), message: DEFAULT_MESSAGES[500], errors: [] };
  }

  const statusCode = exception.getStatus();
  const error = statusText(statusCode);

  // Never forward a 5xx message: it may contain Postgres/Redis internals.
  if (statusCode >= 500) {
    return {
      statusCode,
      error,
      message: DEFAULT_MESSAGES[statusCode] ?? DEFAULT_MESSAGES[500],
      errors: [],
    };
  }
  if (DEFAULT_MESSAGES[statusCode]) {
    return { statusCode, error, message: DEFAULT_MESSAGES[statusCode], errors: [] };
  }

  const response = exception.getResponse();
  if (typeof response === 'string') {
    return { statusCode, error, message: response, errors: [] };
  }

  const payload = response as { message?: unknown; errors?: unknown };
  const message = Array.isArray(payload.message)
    ? payload.message.join('; ')
    : typeof payload.message === 'string'
      ? payload.message
      : error;
  const errors = isFieldErrorArray(payload.errors) ? payload.errors : [];
  return { statusCode, error, message, errors };
}

function describeForLog(exception: unknown): string {
  if (!(exception instanceof Error)) return String(exception);
  const { cause } = exception;
  if (cause === undefined) return exception.stack ?? exception.message;
  return `${exception.stack ?? exception.message}\nCaused by: ${describeForLog(cause)}`;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const body = toErrorResponse(exception);

    if (body.statusCode >= 500) {
      const request = http.getRequest<Request>();
      this.logger.error(
        `${request?.method} ${request?.url} → ${body.statusCode}`,
        describeForLog(exception),
      );
    }

    response.status(body.statusCode).json(body);
  }
}
