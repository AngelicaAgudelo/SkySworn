import 'reflect-metadata';
import { plainToInstance, Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, Matches, Max, Min, validateSync } from 'class-validator';

const NODE_ENVS = ['development', 'production', 'test'] as const;

/**
 * Variables de entorno requeridas por el backend. Se validan al arrancar:
 * si falta o es inválida alguna, la aplicación no inicia (T0.5).
 */
export class EnvironmentVariables {
  @IsIn(NODE_ENVS)
  NODE_ENV: (typeof NODE_ENVS)[number] = 'development';

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT = 3000;

  @Matches(/^postgres(ql)?:\/\/\S+$/, { message: 'debe ser una URL postgres://' })
  DATABASE_URL: string;

  @Matches(/^rediss?:\/\/\S+$/, { message: 'debe ser una URL redis://' })
  REDIS_URL: string;

  @Matches(/^https?:\/\/[^\s/]+$/, { message: 'debe ser un origen http(s)://host[:puerto]' })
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
}

export function validateEnv(config: Record<string, unknown>): EnvironmentVariables {
  const env = plainToInstance(EnvironmentVariables, config, { exposeDefaultValues: true });
  const errors = validateSync(env, { skipMissingProperties: false });
  if (errors.length > 0) {
    const detail = errors
      .map((e) => `${e.property} (${Object.values(e.constraints ?? {}).join('; ')})`)
      .join(', ');
    throw new Error(`Configuración de entorno inválida: ${detail}`);
  }
  return env;
}
