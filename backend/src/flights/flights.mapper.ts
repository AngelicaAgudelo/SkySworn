import type { FlightDTO } from '@skysworn/shared';
import type { FlightWithSeatCounts } from './flights.repository';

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
    availableSeats: Math.max(0, flight.totalSeats - flight.bookedSeats - activeLocks),
  };
}
