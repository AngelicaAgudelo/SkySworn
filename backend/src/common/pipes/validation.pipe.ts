import { BadRequestException, ValidationError, ValidationPipe } from '@nestjs/common';
import type { ApiErrorResponse, ApiFieldError } from '@skysworn/shared';

const CONSTRAINT_MESSAGES: Record<string, string> = {
  whitelistValidation: 'Campo no permitido',
};

/** Aplana los errores de class-validator (incluidos anidados) a `{ field, message }`. */
export function flattenValidationErrors(
  errors: ValidationError[],
  parentPath = '',
): ApiFieldError[] {
  return errors.flatMap((error) => {
    const field = parentPath ? `${parentPath}.${error.property}` : error.property;
    const own = Object.entries(error.constraints ?? {}).map(([key, message]) => ({
      field,
      message: CONSTRAINT_MESSAGES[key] ?? message,
    }));
    return [...own, ...flattenValidationErrors(error.children ?? [], field)];
  });
}

/** ValidationPipe global (spec §7): whitelist + forbidNonWhitelisted + errores con formato A2. */
export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    validationError: { target: false, value: false },
    exceptionFactory: (errors) => {
      const body: ApiErrorResponse = {
        statusCode: 400,
        error: 'Bad Request',
        message: 'Parámetros inválidos',
        errors: flattenValidationErrors(errors),
      };
      return new BadRequestException(body);
    },
  });
}
