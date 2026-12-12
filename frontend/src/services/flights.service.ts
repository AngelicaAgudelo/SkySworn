import type { FlightSearchQuery, FlightSearchResponseDTO } from '@skysworn/shared';
import { apiRequest } from './api.client';

/** `GET /api/flights` con los filtros de búsqueda. */
export function searchFlights(
  query: FlightSearchQuery,
  signal?: AbortSignal,
): Promise<FlightSearchResponseDTO> {
  return apiRequest<FlightSearchResponseDTO>('/flights', {
    query: { ...query },
    signal,
  });
}
