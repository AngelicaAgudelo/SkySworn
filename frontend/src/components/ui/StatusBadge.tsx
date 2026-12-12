import type { FlightStatus } from '@skysworn/shared';
import { STATUS_LABELS } from './statusLabels';

const STATUS_STYLES: Record<FlightStatus, string> = {
  SCHEDULED: 'border-sw-border bg-sw-ivory text-sw-charcoal',
  DELAYED: 'border-sw-peach bg-sw-peach text-sw-charcoal',
  CANCELLED: 'border-sw-red bg-sw-red text-sw-white',
  SOLD_OUT: 'border-sw-red bg-sw-white text-sw-red',
};

export function StatusBadge({ status }: { status: FlightStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-sw-pill border px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLES[status]}`}
    >
      {STATUS_LABELS[status]}
    </span>
  );
}
