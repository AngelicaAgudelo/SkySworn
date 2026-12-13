import type { FlightDTO, FlightStatus } from '@skysworn/shared';
import { canSelectFlight, effectiveStatus } from './flightStatus';

const flight = (status: FlightStatus, availableSeats: number) =>
  ({ status, availableSeats }) as FlightDTO;

describe('canSelectFlight', () => {
  it.each<[FlightStatus, number, boolean]>([
    ['SCHEDULED', 10, true],
    ['SCHEDULED', 0, false],
    ['DELAYED', 10, true],
    ['DELAYED', 0, false],
    ['CANCELLED', 10, false],
    ['CANCELLED', 0, false],
    ['SOLD_OUT', 10, false],
    ['SOLD_OUT', 0, false],
  ])('%s with %i seats → %s', (status, seats, expected) => {
    expect(canSelectFlight(flight(status, seats))).toBe(expected);
  });
});

describe('effectiveStatus', () => {
  it.each<[FlightStatus, number, FlightStatus]>([
    ['SCHEDULED', 10, 'SCHEDULED'],
    ['DELAYED', 10, 'DELAYED'],
    ['SCHEDULED', 0, 'SOLD_OUT'],
    ['DELAYED', 0, 'SOLD_OUT'],
    ['SOLD_OUT', 10, 'SOLD_OUT'],
    ['CANCELLED', 0, 'CANCELLED'],
  ])('%s with %i seats is shown as %s', (status, seats, expected) => {
    expect(effectiveStatus(flight(status, seats))).toBe(expected);
  });
});
