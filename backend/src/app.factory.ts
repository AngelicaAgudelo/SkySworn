import { type INestApplication, type NestApplicationOptions } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { createValidationPipe } from './common/pipes/validation.pipe';
import { jsonBodyParser, urlencodedBodyParser } from './common/security/body-parser';

export const API_PREFIX = 'api';

/** Crea la app con toda la seguridad transversal (usada por main.ts y por las pruebas e2e). */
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
    // Solo el origen del frontend recibe Access-Control-Allow-Origin (T0.9).
    origin: (origin, callback) => callback(null, origin === allowedOrigin),
    methods: ['GET', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type'],
    maxAge: 600,
  });
  app.setGlobalPrefix(API_PREFIX);
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableShutdownHooks();
  return app;
}
