import type { FlightSeatMapDTO, LockSeatRequest, SeatDTO } from '@skysworn/shared';
import { apiRequest } from './api.client';

function seatsPath(flightId: string): string {
  return `/flights/${encodeURIComponent(flightId)}/seats`;
}

export function getSeatMap(flightId: string, signal?: AbortSignal): Promise<FlightSeatMapDTO> {
  return apiRequest<FlightSeatMapDTO>(seatsPath(flightId), { signal });
}

export function lockSeat(
  flightId: string,
  seatId: string,
  body: LockSeatRequest,
): Promise<SeatDTO> {
  return apiRequest<SeatDTO>(`${seatsPath(flightId)}/${encodeURIComponent(seatId)}/lock`, {
    method: 'POST',
    body,
  });
}
