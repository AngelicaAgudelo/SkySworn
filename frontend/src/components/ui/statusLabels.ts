import type { FlightStatus } from '@skysworn/shared';

export const STATUS_LABELS: Record<FlightStatus, string> = {
  SCHEDULED: 'A tiempo',
  DELAYED: 'Retrasado',
  CANCELLED: 'Cancelado',
  SOLD_OUT: 'Agotado',
};
