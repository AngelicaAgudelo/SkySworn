import { type INestApplication, type NestApplicationOptions } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { createValidationPipe } from './common/pipes/validation.pipe';
import { jsonBodyParser, urlencodedBodyParser } from './common/security/body-parser';
import { OriginRestrictedIoAdapter } from './realtime/origin-restricted-io.adapter';

export const API_PREFIX = 'api';

/** Shared by main.ts and the e2e tests so both run with the same security setup. */
export async function createApp(options: NestApplicationOptions = {}): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    ...options,
    bodyParser: false,
  });
  const config = app.get(ConfigService);
  const allowedOrigin = config.getOrThrow<string>('FRONTEND_ORIGIN');

  app.disable('x-powered-by');
  app.use(jsonBodyParser, urlencodedBodyParser);
  app.enableCors({
    origin: (origin, callback) => callback(null, origin === allowedOrigin),
    methods: ['GET', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
    // x-session-id identifies the lock holder; idempotency-key deduplicates bookings (HU3 spec §6).
    allowedHeaders: ['Content-Type', 'x-session-id', 'idempotency-key'],
    // The countdown reads the server clock from Date (D6); CORS hides it by default.
    exposedHeaders: ['Date'],
    maxAge: 600,
  });
  app.useWebSocketAdapter(new OriginRestrictedIoAdapter(app, allowedOrigin));
  app.setGlobalPrefix(API_PREFIX);
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableShutdownHooks();
  return app;
}
