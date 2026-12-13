import { ServiceUnavailableException } from '@nestjs/common';

/** The lock store cannot be reached: callers fail closed with 503 (spec §7, A4). */
export class SeatLockUnavailableError extends ServiceUnavailableException {
  constructor(cause: unknown) {
    super('Seat lock store unavailable', { cause });
  }
}
