import { Injectable, SetMetadata } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  ThrottlerGuard,
  type ThrottlerModuleOptions,
  type ThrottlerRequest,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import type { EnvironmentVariables } from '../config/env.validation';

type NumericEnv = {
  [K in keyof EnvironmentVariables]: EnvironmentVariables[K] extends number ? K : never;
}[keyof EnvironmentVariables];

/** Per-route limits, read from validated environment variables (Q11). */
export const ROUTE_THROTTLES = {
  search: { limit: 'SEARCH_THROTTLE_LIMIT', ttl: 'SEARCH_THROTTLE_TTL_MS' },
  status: { limit: 'STATUS_THROTTLE_LIMIT', ttl: 'STATUS_THROTTLE_TTL_MS' },
  seatLock: { limit: 'SEAT_LOCK_THROTTLE_LIMIT', ttl: 'SEAT_LOCK_THROTTLE_TTL_MS' },
  booking: { limit: 'BOOKING_THROTTLE_LIMIT', ttl: 'BOOKING_THROTTLE_TTL_MS' },
} as const satisfies Record<string, { limit: NumericEnv; ttl: NumericEnv }>;

export type RouteThrottleName = keyof typeof ROUTE_THROTTLES;

const ROUTE_THROTTLE_KEY = 'skysworn:route-throttle';

/** Replaces the global limit of a handler or controller with its configured route limit. */
export const RouteThrottle = (name: RouteThrottleName) => SetMetadata(ROUTE_THROTTLE_KEY, name);

@Injectable()
export class RouteThrottlerGuard extends ThrottlerGuard {
  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storage: ThrottlerStorage,
    reflector: Reflector,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {
    super(options, storage, reflector);
  }

  protected override handleRequest(request: ThrottlerRequest): Promise<boolean> {
    const { context } = request;
    const name = this.reflector.getAllAndOverride<RouteThrottleName | undefined>(
      ROUTE_THROTTLE_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!name) return super.handleRequest(request);

    const keys = ROUTE_THROTTLES[name];
    const ttl = this.config.get(keys.ttl, { infer: true });
    return super.handleRequest({
      ...request,
      limit: this.config.get(keys.limit, { infer: true }),
      ttl,
      blockDuration: ttl,
    });
  }
}
