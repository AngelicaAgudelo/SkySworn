import type { FlightDTO } from '@skysworn/shared';
import type { FlightWithSeatCounts, SeatCounts } from './flights.repository';

/** Total minus BOOKED minus active locks, never negative: the one availability formula (A1). */
export function availableSeats(counts: SeatCounts, activeLocks: number): number {
  return Math.max(0, counts.totalSeats - counts.bookedSeats - activeLocks);
}

/** The only way a flight leaves the API: the 9 public fields of the contract (spec §7). */
export function toFlightDTO(flight: FlightWithSeatCounts, activeLocks: number): FlightDTO {
  return {
    id: flight.id,
    flightNumber: flight.flightNumber,
    origin: flight.origin,
    destination: flight.destination,
    departureTime: flight.departureTime.toISOString(),
    arrivalTime: flight.arrivalTime.toISOString(),
    basePrice: flight.basePrice,
    status: flight.status,
    availableSeats: availableSeats(flight, activeLocks),
  };
}
