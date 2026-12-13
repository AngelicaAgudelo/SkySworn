import type { HealthResponse } from '@skysworn/shared';
import { apiRequest } from './api.client';

export function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return apiRequest<HealthResponse>('/health', { signal });
}
