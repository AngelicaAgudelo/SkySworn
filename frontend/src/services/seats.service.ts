import type {
  FlightSeatMapDTO,
  LockSeatRequest,
  ReleaseSeatResponse,
  SeatDTO,
} from '@skysworn/shared';
import { apiRequest } from './api.client';

function seatsPath(flightId: string): string {
  return `/flights/${encodeURIComponent(flightId)}/seats`;
}

function lockPath(flightId: string, seatId: string): string {
  return `${seatsPath(flightId)}/${encodeURIComponent(seatId)}/lock`;
}

export function getSeatMap(flightId: string, signal?: AbortSignal): Promise<FlightSeatMapDTO> {
  return apiRequest<FlightSeatMapDTO>(seatsPath(flightId), { signal });
}

export function lockSeat(
  flightId: string,
  seatId: string,
  body: LockSeatRequest,
): Promise<SeatDTO> {
  return apiRequest<SeatDTO>(lockPath(flightId, seatId), {
    method: 'POST',
    body,
  });
}

/** The sessionId travels in a header, never in the URL (Q2). */
export function releaseSeat(
  flightId: string,
  seatId: string,
  sessionId: string,
): Promise<ReleaseSeatResponse> {
  return apiRequest<ReleaseSeatResponse>(lockPath(flightId, seatId), {
    method: 'DELETE',
    headers: { 'x-session-id': sessionId },
  });
}
