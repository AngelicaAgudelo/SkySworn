import type { FlightSeatMapDTO } from '@skysworn/shared';
import { apiRequest } from './api.client';

export function getSeatMap(flightId: string, signal?: AbortSignal): Promise<FlightSeatMapDTO> {
  return apiRequest<FlightSeatMapDTO>(`/flights/${encodeURIComponent(flightId)}/seats`, {
    signal,
  });
}
