import type { FlightDTO } from '@skysworn/shared';
import type { FlightWithSeatCounts } from './flights.repository';

/**
 * Único punto de salida de un vuelo hacia la API: solo los 9 campos públicos (spec §7).
 * `availableSeats = max(0, total − BOOKED − bloqueos vigentes)`.
 */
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
