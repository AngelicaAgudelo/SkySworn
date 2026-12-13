import type { FlightSeatMapDTO } from '@skysworn/shared';
import { StatusBadge } from '../../../components/ui/StatusBadge';
import { formatDepartureDay, formatPrice, formatTime } from '../../flights/format';

export function FlightSummary({ map }: { map: FlightSeatMapDTO }) {
  return (
    <p
      data-testid="flight-summary"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-sw-muted"
    >
      <StatusBadge status={map.status} />
      <span className="font-semibold text-sw-charcoal">{map.flightNumber}</span>
      <span className="font-semibold text-sw-charcoal">
        {map.origin} → {map.destination}
      </span>
      <span>
        {formatDepartureDay(map.departureTime)} · {formatTime(map.departureTime)} (hora Colombia)
      </span>
      <span>
        Tarifa base{' '}
        <span className="font-heading font-bold text-sw-red">{formatPrice(map.basePrice)}</span>
      </span>
    </p>
  );
}
