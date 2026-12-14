import {
  SeatStatus,
  type FlightSeatMapDTO,
  type SeatBookedPayload,
  type SeatDTO,
  type SeatLockedPayload,
  type SeatReleasedPayload,
} from '@skysworn/shared';

/** Returns the same map when the seat is unknown, BOOKED or already in that state. */
function updateSeat(
  map: FlightSeatMapDTO,
  seatId: string,
  next: (seat: SeatDTO) => SeatDTO | null,
): FlightSeatMapDTO {
  const current = findSeat(map, seatId);
  if (!current || current.status === SeatStatus.BOOKED) return map;
  const updated = next(current);
  if (!updated) return map;
  return { ...map, seats: map.seats.map((seat) => (seat === current ? updated : seat)) };
}

/** Idempotent: the same event twice, or the echo of a lock already applied, changes nothing. */
export function applySeatLocked(
  map: FlightSeatMapDTO,
  { seatId, lockedBy, lockExpiresAt }: SeatLockedPayload,
): FlightSeatMapDTO {
  return updateSeat(map, seatId, (seat) =>
    seat.status === SeatStatus.LOCKED &&
    seat.lockedBy === lockedBy &&
    seat.lockExpiresAt === lockExpiresAt
      ? null
      : { ...seat, status: SeatStatus.LOCKED, lockedBy, lockExpiresAt },
  );
}

/** Idempotent: releasing a seat that is not locked changes nothing. */
export function applySeatReleased(
  map: FlightSeatMapDTO,
  { seatId }: SeatReleasedPayload,
): FlightSeatMapDTO {
  return updateSeat(map, seatId, (seat) =>
    seat.status === SeatStatus.LOCKED
      ? { ...seat, status: SeatStatus.AVAILABLE, lockedBy: null, lockExpiresAt: null }
      : null,
  );
}

/** Idempotent and permanent: BOOKED seats and unknown ids are left as they are. */
export function applySeatBooked(
  map: FlightSeatMapDTO,
  { seatIds }: SeatBookedPayload,
): FlightSeatMapDTO {
  return seatIds.reduce(
    (current, seatId) =>
      updateSeat(current, seatId, (seat) => ({
        ...seat,
        status: SeatStatus.BOOKED,
        lockedBy: null,
        lockExpiresAt: null,
      })),
    map,
  );
}

export function findSeat(map: FlightSeatMapDTO, seatId: string): SeatDTO | undefined {
  return map.seats.find((seat) => seat.id === seatId);
}
