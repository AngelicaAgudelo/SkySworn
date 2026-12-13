import type {
  FlightAvailabilityChangedPayload,
  FlightDTO,
  FlightSearchResponseDTO,
  FlightStatusChangedPayload,
} from '@skysworn/shared';

function replaceIn(list: FlightDTO[], flight: FlightDTO): FlightDTO[] {
  return list.some((f) => f.id === flight.id)
    ? list.map((f) => (f.id === flight.id ? flight : f))
    : list;
}

/** Returns the same object when the flight is not in the results. */
export function replaceFlight(
  results: FlightSearchResponseDTO,
  flight: FlightDTO,
): FlightSearchResponseDTO {
  const outbound = replaceIn(results.outbound, flight);
  const inbound = replaceIn(results.inbound, flight);
  if (outbound === results.outbound && inbound === results.inbound) return results;
  return { outbound, inbound };
}

export function findFlight(
  results: FlightSearchResponseDTO,
  flightId: string,
): FlightDTO | undefined {
  return [...results.outbound, ...results.inbound].find((f) => f.id === flightId);
}

/** Returns the same object when the flight is not on screen or already has that status. */
export function applyStatusChange(
  results: FlightSearchResponseDTO,
  { flightId, status }: FlightStatusChangedPayload,
): FlightSearchResponseDTO {
  const flight = findFlight(results, flightId);
  if (!flight || flight.status === status) return results;
  return replaceFlight(results, { ...flight, status });
}

/** Returns the same object when the flight is not on screen or already has that count. */
export function applyAvailabilityChange(
  results: FlightSearchResponseDTO,
  { flightId, availableSeats }: FlightAvailabilityChangedPayload,
): FlightSearchResponseDTO {
  const flight = findFlight(results, flightId);
  if (!flight || flight.availableSeats === availableSeats) return results;
  return replaceFlight(results, { ...flight, availableSeats });
}

/**
 * Q16: only flights with a seat for every passenger are shown. Applied at render time, so a
 * flight hidden by a live drop comes back when seats free up again.
 */
export function withRoomFor(
  results: FlightSearchResponseDTO,
  passengers: number,
): FlightSearchResponseDTO {
  const withRoom = (flights: FlightDTO[]) => flights.filter((f) => f.availableSeats >= passengers);
  return { outbound: withRoom(results.outbound), inbound: withRoom(results.inbound) };
}
