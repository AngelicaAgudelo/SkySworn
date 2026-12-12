import type { FlightSearchQuery, FlightSearchResponseDTO } from '@skysworn/shared';
import { apiRequest } from './api.client';

export function searchFlights(
  query: FlightSearchQuery,
  signal?: AbortSignal,
): Promise<FlightSearchResponseDTO> {
  return apiRequest<FlightSearchResponseDTO>('/flights', {
    query: { ...query },
    signal,
  });
}
