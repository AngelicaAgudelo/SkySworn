import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

/**
 * One request header, by lowercase name. Unlike `@Headers()`, it takes pipes:
 * `@RequestHeader('x-session-id', parseUuidV4('x-session-id'))`.
 */
export const RequestHeader = createParamDecorator(
  (name: string, context: ExecutionContext): string | string[] | undefined =>
    context.switchToHttp().getRequest<Request>().headers[name],
);
