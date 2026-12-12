import { json, urlencoded, type RequestHandler } from 'express';
import type { ApiErrorResponse } from '@skysworn/shared';
import { statusText } from '../filters/all-exceptions.filter';

export const BODY_LIMIT = '10kb';

/**
 * Express parsers run before the Nest pipeline, so their errors (413 for size, 400 for
 * malformed JSON) never reach the global filter: this wrapper returns them as
 * `ApiErrorResponse` without a stack.
 */
function safeParser(parser: RequestHandler): RequestHandler {
  return (req, res, next) => {
    parser(req, res, (err?: unknown) => {
      if (!err) return next();
      const raw = err as { status?: number; type?: string };
      const statusCode = raw.status === 413 ? 413 : raw.status === 415 ? 415 : 400;
      const body: ApiErrorResponse = {
        statusCode,
        error: statusText(statusCode),
        message:
          statusCode === 413
            ? `El cuerpo de la petición supera el límite de ${BODY_LIMIT}`
            : 'El cuerpo de la petición no es válido',
        errors: [],
      };
      res.status(statusCode).json(body);
    });
  };
}

export const jsonBodyParser = safeParser(json({ limit: BODY_LIMIT }));
export const urlencodedBodyParser = safeParser(urlencoded({ extended: false, limit: BODY_LIMIT }));
