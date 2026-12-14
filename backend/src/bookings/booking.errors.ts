import { ConflictException, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import type { ApiErrorResponse } from '@skysworn/shared';

function seatConflict(message: string, seatNumbers: string[]): ApiErrorResponse {
  return {
    statusCode: 409,
    error: 'Conflict',
    message,
    errors: seatNumbers.map((seatNumber) => ({ field: 'seatIds', message: seatNumber })),
  };
}

/** A1: one `seatIds` error per seat whose lock expired or belongs to another session. */
export class SeatsNotHeldError extends ConflictException {
  constructor(seatNumbers: string[]) {
    super(seatConflict('Ya no tienes reservados estos asientos', seatNumbers));
  }
}

export class SeatsAlreadyBookedError extends ConflictException {
  constructor(seatNumbers: string[]) {
    super(seatConflict('Estos asientos ya fueron comprados', seatNumbers));
  }
}

/** The seat does not exist or belongs to another flight (X1, X6). */
export class SeatNotFoundError extends NotFoundException {
  constructor() {
    super('Asiento no encontrado');
  }
}

/** Another booking already has the PNR: the transaction was rolled back and may be retried. */
export class PnrCollisionError extends Error {
  constructor() {
    super('PNR collision');
    this.name = 'PnrCollisionError';
  }
}

export class PnrExhaustedError extends InternalServerErrorException {
  constructor(attempts: number) {
    super(`No unique PNR after ${attempts} attempts`);
  }
}

export class IdempotencyKeyConflictError extends ConflictException {
  constructor() {
    super('La clave de idempotencia ya fue utilizada por otra sesión');
  }
}

export class FlightNotBookableError extends ConflictException {
  constructor() {
    super('El vuelo no admite reservas');
  }
}

/** Another concurrent transaction committed the same idempotency key; caller re-reads it. */
export class IdempotencyKeyCollisionError extends Error {
  constructor() {
    super('Idempotency key collision');
    this.name = 'IdempotencyKeyCollisionError';
  }
}
