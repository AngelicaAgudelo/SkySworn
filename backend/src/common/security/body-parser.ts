import { json, urlencoded, type RequestHandler } from 'express';
import type { ApiErrorResponse } from '@skysworn/shared';
import { statusText } from '../filters/all-exceptions.filter';

export const BODY_LIMIT = '10kb';

/**
 * Envuelve un parser de Express para que sus errores (413 por tamaño, 400 por JSON
 * malformado) respondan con el formato `ApiErrorResponse` y sin stack: estos errores
 * ocurren antes del pipeline de Nest y no pasan por el filtro global.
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
