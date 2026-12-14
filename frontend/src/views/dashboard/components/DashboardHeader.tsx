import { Link } from 'react-router-dom';
import type { OccupancyFlightDTO } from '@skysworn/shared';
import { BrandIcon } from '../../../components/ui/BrandIcon';
import { buttonClassName } from '../../../components/ui/buttonStyles';
import { StatusBadge } from '../../../components/ui/StatusBadge';
import { seatMapPath } from '../../../routes';
import { formatDepartureDay, formatTime } from '../../flights/format';
import { ConnectionIndicator, type ConnectionState } from './ConnectionIndicator';

export function DashboardHeader({
  flight,
  connection,
}: {
  flight: OccupancyFlightDTO;
  connection: ConnectionState;
}) {
  return (
    <header className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2.5">
          <BrandIcon name="seat" className="h-7 w-7 text-sw-red" />
          <h1 className="text-2xl font-bold text-sw-red sm:text-3xl">Ocupación del vuelo</h1>
        </div>
        <p
          data-testid="dashboard-flight-summary"
          className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-sw-muted"
        >
          <StatusBadge status={flight.status} />
          <span className="font-semibold text-sw-charcoal">{flight.flightNumber}</span>
          <span className="font-semibold text-sw-charcoal">
            {flight.origin} → {flight.destination}
          </span>
          <span className="tabular-nums">
            {formatDepartureDay(flight.departureTime)} · {formatTime(flight.departureTime)}–
            {formatTime(flight.arrivalTime)} (hora Colombia)
          </span>
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-4">
        <ConnectionIndicator state={connection} />
        <Link
          to={seatMapPath(flight.id, 1)}
          className={buttonClassName('secondary', 'whitespace-nowrap')}
        >
          Ver mapa de asientos
        </Link>
      </div>
    </header>
  );
}
