import 'reflect-metadata';
import { plainToInstance, Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, Matches, Max, Min, validateSync } from 'class-validator';

const NODE_ENVS = ['development', 'production', 'test'] as const;

/** Validated at startup: the app refuses to boot if any variable is missing or invalid. */
export class EnvironmentVariables {
  @IsIn(NODE_ENVS)
  NODE_ENV: (typeof NODE_ENVS)[number] = 'development';

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT = 3000;

  @Matches(/^postgres(ql)?:\/\/\S+$/, { message: 'must be a postgres:// URL' })
  DATABASE_URL: string;

  @Matches(/^rediss?:\/\/\S+$/, { message: 'must be a redis:// URL' })
  REDIS_URL: string;

  @Matches(/^https?:\/\/[^\s/]+$/, { message: 'must be an http(s)://host[:port] origin' })
  FRONTEND_ORIGIN: string;

  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  STATUS_SIMULATOR_ENABLED = false;

  @Type(() => Number)
  @IsInt()
  @Min(1000)
  THROTTLE_TTL_MS = 60_000;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  THROTTLE_LIMIT = 100;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  SEARCH_THROTTLE_LIMIT = 60;

  @Type(() => Number)
  @IsInt()
  @Min(1000)
  SEARCH_THROTTLE_TTL_MS = 60_000;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  STATUS_THROTTLE_LIMIT = 20;

  @Type(() => Number)
  @IsInt()
  @Min(1000)
  STATUS_THROTTLE_TTL_MS = 60_000;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  SEAT_LOCK_THROTTLE_LIMIT = 120;

  @Type(() => Number)
  @IsInt()
  @Min(1000)
  SEAT_LOCK_THROTTLE_TTL_MS = 60_000;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  BOOKING_THROTTLE_LIMIT = 10;

  @Type(() => Number)
  @IsInt()
  @Min(1000)
  BOOKING_THROTTLE_TTL_MS = 60_000;

  /** Price of one extra checked bag in whole COP (HU3 Q4); 0 is valid, so blank is not read as 0. */
  @Transform(({ value }) =>
    typeof value === 'string' && value.trim() === '' ? NaN : Number(value),
  )
  @IsInt()
  @Min(0)
  EXTRA_BAGGAGE_FEE_COP = 120_000;

  /** Lifetime of a seat lock; tests shorten it (A5). */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  SEAT_LOCK_TTL_SECONDS = 300;

  /** How often the worker releases expired locks (spec §3: 5 s); tests shorten it (D3). */
  @Type(() => Number)
  @IsInt()
  @Min(100)
  @Max(60_000)
  SEAT_LOCK_SWEEP_INTERVAL_MS = 5000;
}

export function validateEnv(config: Record<string, unknown>): EnvironmentVariables {
  const env = plainToInstance(EnvironmentVariables, config, { exposeDefaultValues: true });
  const errors = validateSync(env, { skipMissingProperties: false });
  if (errors.length > 0) {
    const detail = errors
      .map((e) => `${e.property} (${Object.values(e.constraints ?? {}).join('; ')})`)
      .join(', ');
    throw new Error(`Invalid environment configuration: ${detail}`);
  }
  return env;
}
