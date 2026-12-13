import { SeatStatus, type SeatDTO } from '@skysworn/shared';
import type { Seat } from './seat.entity';

export interface SeatLockView {
  /** `hashSessionId` of the holder (Q2). */
  lockedBy: string;
  expiresAt: string;
}

/** The only way a seat leaves the API: BOOKED in PostgreSQL wins over any lock. */
export function toSeatDTO(seat: Seat, lock: SeatLockView | undefined): SeatDTO {
  const locked = seat.status === SeatStatus.AVAILABLE && lock !== undefined;
  return {
    id: seat.id,
    flightId: seat.flightId,
    seatNumber: seat.seatNumber,
    rowNumber: seat.rowNumber,
    columnLetter: seat.columnLetter,
    seatClass: seat.seatClass,
    priceModifier: seat.priceModifier,
    status: locked ? SeatStatus.LOCKED : seat.status,
    lockedBy: locked ? lock.lockedBy : null,
    lockExpiresAt: locked ? lock.expiresAt : null,
  };
}
