import {
  registerDecorator,
  type ValidationArguments,
  type ValidationOptions,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { MAX_PASSENGERS, MIN_PASSENGERS, parsePassengers } from '@skysworn/shared';
import { isCalendarDate, todayUtc } from './calendar-date';

export function IsCalendarDate(options?: ValidationOptions): PropertyDecorator {
  return (target, propertyName) =>
    registerDecorator({
      name: 'isCalendarDate',
      target: target.constructor,
      propertyName: propertyName as string,
      options: { message: 'Debe ser una fecha válida con formato YYYY-MM-DD', ...options },
      validator: { validate: (value: unknown) => isCalendarDate(value) },
    });
}

/** Only checks values that are already valid calendar dates. */
export function IsNotBeforeTodayUtc(options?: ValidationOptions): PropertyDecorator {
  return (target, propertyName) =>
    registerDecorator({
      name: 'isNotBeforeTodayUtc',
      target: target.constructor,
      propertyName: propertyName as string,
      options: { message: 'La fecha no puede ser anterior a hoy (UTC)', ...options },
      validator: {
        // Lexicographic order matches chronological order for YYYY-MM-DD.
        validate: (value: unknown) => !isCalendarDate(value) || value >= todayUtc(),
      },
    });
}

export function IsDifferentFrom(property: string, options?: ValidationOptions): PropertyDecorator {
  return (target, propertyName) =>
    registerDecorator({
      name: 'isDifferentFrom',
      target: target.constructor,
      propertyName: propertyName as string,
      constraints: [property],
      options,
      validator: {
        validate: (value: unknown, args: ValidationArguments) =>
          value !== (args.object as Record<string, unknown>)[property],
      },
    });
}

/** Only compares when both values are valid calendar dates. */
export function IsNotBeforeDate(property: string, options?: ValidationOptions): PropertyDecorator {
  return (target, propertyName) =>
    registerDecorator({
      name: 'isNotBeforeDate',
      target: target.constructor,
      propertyName: propertyName as string,
      constraints: [property],
      options,
      validator: {
        validate: (value: unknown, args: ValidationArguments) => {
          const other = (args.object as Record<string, unknown>)[property];
          return !isCalendarDate(value) || !isCalendarDate(other) || value >= other;
        },
      },
    });
}

/** The property may be present, even empty, only when `allowed(object)` is true. */
export function IsAbsentUnless<T extends object>(
  allowed: (object: T) => boolean,
  options?: ValidationOptions,
): PropertyDecorator {
  return (target, propertyName) =>
    registerDecorator({
      name: 'isAbsentUnless',
      target: target.constructor,
      propertyName: propertyName as string,
      options,
      validator: {
        validate: (value: unknown, args: ValidationArguments) =>
          value === undefined || allowed(args.object as T),
      },
    });
}

/** Only strings are normalized; arrays and other types are rejected by the validators. */
export const NormalizeIata = (): PropertyDecorator =>
  Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value));

/** Query values arrive as strings; anything `parsePassengers` rejects is kept for the validator. */
export const ParsePassengers = (): PropertyDecorator =>
  Transform(({ value }) => parsePassengers(value) ?? value);

export function IsPassengerCount(options?: ValidationOptions): PropertyDecorator {
  return (target, propertyName) =>
    registerDecorator({
      name: 'isPassengerCount',
      target: target.constructor,
      propertyName: propertyName as string,
      options: {
        message: `Debe ser un número entero entre ${MIN_PASSENGERS} y ${MAX_PASSENGERS}`,
        ...options,
      },
      validator: {
        validate: (value: unknown) =>
          Number.isInteger(value) &&
          (value as number) >= MIN_PASSENGERS &&
          (value as number) <= MAX_PASSENGERS,
      },
    });
}

/**
 * Applies a shared `*Error` rule (Q7, Q8) so the API rejects exactly what the checkout form
 * rejects, with the same message. Non-strings are rejected before the rule runs.
 */
export function SatisfiesRule<T extends object>(
  rule: (value: string, object: T) => string | null,
  options?: ValidationOptions,
): PropertyDecorator {
  const failure = (value: unknown, object: T): string | null =>
    typeof value === 'string' ? rule(value, object) : 'Debe ser texto';
  return (target, propertyName) =>
    registerDecorator({
      name: 'satisfiesRule',
      target: target.constructor,
      propertyName: propertyName as string,
      options,
      validator: {
        validate: (value: unknown, args: ValidationArguments) =>
          failure(value, args.object as T) === null,
        defaultMessage: (args?: ValidationArguments) =>
          (args && failure(args.value, args.object as T)) ?? 'Valor inválido',
      },
    });
}

/** Only strings are normalized; anything else is kept for the validators to reject. */
export const NormalizeWith = (normalize: (value: string) => string): PropertyDecorator =>
  Transform(({ value }) => (typeof value === 'string' ? normalize(value) : value));
