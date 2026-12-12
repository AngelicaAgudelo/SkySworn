import {
  registerDecorator,
  type ValidationArguments,
  type ValidationOptions,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { isCalendarDate, todayUtc } from './calendar-date';

/** `YYYY-MM-DD` estricto y día real del calendario (rechaza 2026-02-30, "mañana", 2026/12/20…). */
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

/** La fecha no puede ser anterior a hoy (UTC). Solo evalúa fechas ya válidas. */
export function IsNotBeforeTodayUtc(options?: ValidationOptions): PropertyDecorator {
  return (target, propertyName) =>
    registerDecorator({
      name: 'isNotBeforeTodayUtc',
      target: target.constructor,
      propertyName: propertyName as string,
      options: { message: 'La fecha no puede ser anterior a hoy (UTC)', ...options },
      validator: {
        // Comparación lexicográfica válida para YYYY-MM-DD.
        validate: (value: unknown) => !isCalendarDate(value) || value >= todayUtc(),
      },
    });
}

/** El valor debe ser distinto del de otra propiedad del mismo objeto. */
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

/** El campo solo puede venir (aunque sea vacío) cuando `allowed(objeto)` es verdadero. */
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

/** Sanitiza códigos IATA: trim + mayúsculas (solo si es string; arreglos u otros tipos se rechazan después). */
export const NormalizeIata = (): PropertyDecorator =>
  Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value));
