import { FlightStatus, type FlightDTO } from '@skysworn/shared';

/** A flight with no seats left is shown as sold out (Q4); a cancellation always wins. */
export function effectiveStatus(
  flight: Pick<FlightDTO, 'status' | 'availableSeats'>,
): FlightStatus {
  if (flight.status === FlightStatus.CANCELLED) return FlightStatus.CANCELLED;
  if (flight.availableSeats <= 0) return FlightStatus.SOLD_OUT;
  return flight.status;
}

export function canSelectFlight(flight: Pick<FlightDTO, 'status' | 'availableSeats'>): boolean {
  const status = effectiveStatus(flight);
  return status === FlightStatus.SCHEDULED || status === FlightStatus.DELAYED;
}
