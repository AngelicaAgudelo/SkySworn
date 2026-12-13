import type {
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
