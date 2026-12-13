import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ThrottlerModule } from '@nestjs/throttler';
import { BookingsModule } from './bookings/bookings.module';
import { validateEnv } from './common/config/env.validation';
import { DatabaseModule } from './common/database/database.module';
import { HealthModule } from './common/health/health.module';
import { RedisModule } from './common/redis/redis.module';
import { RouteThrottlerGuard } from './common/security/route-throttle';
import { FlightsModule } from './flights/flights.module';
import { RealtimeModule } from './realtime/realtime.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      validate: validateEnv,
      // Tests rely only on the process environment (test/test-env.ts).
      ignoreEnvFile: process.env.NODE_ENV === 'test',
      envFilePath: ['.env', '../.env'],
    }),
    EventEmitterModule.forRoot(),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        throttlers: [
          {
            name: 'default',
            ttl: config.getOrThrow<number>('THROTTLE_TTL_MS'),
            limit: config.getOrThrow<number>('THROTTLE_LIMIT'),
          },
        ],
      }),
    }),
    DatabaseModule,
    RedisModule,
    HealthModule,
    FlightsModule,
    BookingsModule,
    RealtimeModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: RouteThrottlerGuard }],
})
export class AppModule {}
