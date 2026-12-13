import type {
  FlightDTO,
  FlightSearchQuery,
  FlightSearchResponseDTO,
  FlightStatus,
  UpdateFlightStatusRequest,
} from '@skysworn/shared';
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

export function updateFlightStatus(id: string, status: FlightStatus): Promise<FlightDTO> {
  const body: UpdateFlightStatusRequest = { status };
  return apiRequest<FlightDTO>(`/flights/${encodeURIComponent(id)}/status`, {
    method: 'PATCH',
    body,
  });
}
