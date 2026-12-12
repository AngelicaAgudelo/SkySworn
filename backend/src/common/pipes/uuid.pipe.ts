import { BadRequestException, ParseUUIDPipe } from '@nestjs/common';
import type { ApiErrorResponse } from '@skysworn/shared';

/** Strict UUID v4 for a route parameter, reported in the field error format. */
export function parseUuidV4(field: string): ParseUUIDPipe {
  return new ParseUUIDPipe({
    version: '4',
    exceptionFactory: () => {
      const body: ApiErrorResponse = {
        statusCode: 400,
        error: 'Bad Request',
        message: 'Parámetros inválidos',
        errors: [{ field, message: 'Debe ser un UUID v4' }],
      };
      return new BadRequestException(body);
    },
  });
}
