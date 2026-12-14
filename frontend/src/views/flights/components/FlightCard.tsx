import easyBookingIcon from '@brand/icons/easy-booking.png';
import { Link } from 'react-router-dom';
import { FlightStatus, type FlightDTO } from '@skysworn/shared';
import { Button } from '../../../components/ui/Button';
import { TEXT_LINK_CLASS } from '../../../components/ui/buttonStyles';
import { StatusBadge } from '../../../components/ui/StatusBadge';
import { dashboardPath } from '../../../routes';
import { canSelectFlight, effectiveStatus } from '../flightStatus';
import { dayOffset, formatDuration, formatPrice, formatSeats, formatTime } from '../format';

export interface FlightCardProps {
  flight: FlightDTO;
  onSelect?: (flight: FlightDTO) => void;
  /** Briefly set after a realtime status change. */
  highlighted?: boolean;
}

export function FlightCard({ flight, onSelect, highlighted = false }: FlightCardProps) {
  const offset = dayOffset(flight.departureTime, flight.arrivalTime);
  const status = effectiveStatus(flight);
  const selectable = canSelectFlight(flight);
  const actionLabel = selectable
    ? 'Seleccionar'
    : status === FlightStatus.CANCELLED
      ? 'Vuelo cancelado'
      : 'Sin cupos';

  return (
    <article
      aria-label={`Vuelo ${flight.flightNumber}`}
      data-highlighted={highlighted || undefined}
      className={`flex flex-col gap-4 rounded-sw-md border bg-sw-white p-4 shadow-sw-card transition-[border-color,box-shadow] duration-500 sm:flex-row sm:items-center sm:justify-between ${
        highlighted ? 'border-sw-orange ring-2 ring-sw-orange' : 'border-sw-border ring-0'
      }`}
    >
      <div className="flex flex-1 flex-col gap-2">
        <div className="flex items-center gap-3">
          <div className="w-20 shrink-0 text-center">
            <p
              data-testid="departure-time"
              className="font-heading text-2xl font-bold tabular-nums"
            >
              {formatTime(flight.departureTime)}
            </p>
            <p className="text-sm font-medium text-sw-muted">{flight.origin}</p>
          </div>
          <div className="flex flex-1 flex-col items-center px-2 text-xs text-sw-muted">
            <span>{formatDuration(flight.departureTime, flight.arrivalTime)}</span>
            <span aria-hidden="true" className="my-1 h-px w-full bg-sw-peach" />
            <span>Directo</span>
          </div>
          <div className="w-20 shrink-0 text-center">
            <p className="font-heading text-2xl font-bold tabular-nums">
              {formatTime(flight.arrivalTime)}
              {offset > 0 && (
                <sup className="ml-0.5 text-xs font-semibold text-sw-red">+{offset}</sup>
              )}
            </p>
            <p className="text-sm font-medium text-sw-muted">{flight.destination}</p>
          </div>
        </div>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-sw-muted">
          <StatusBadge status={status} />
          <span className="font-semibold text-sw-charcoal">{flight.flightNumber}</span>
          <span>Hora local (Colombia)</span>
          {selectable && <span>{formatSeats(flight.availableSeats)}</span>}
        </p>
      </div>

      <div className="flex items-center justify-between gap-4 border-t border-sw-border pt-3 sm:w-56 sm:shrink-0 sm:flex-col sm:items-end sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0">
        <div className="sm:text-right">
          <p className="text-xs text-sw-muted">Tarifa desde</p>
          <p data-testid="flight-price" className="font-heading text-xl font-bold text-sw-red">
            {formatPrice(flight.basePrice)}
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <Button
            disabled={!selectable}
            icon={selectable ? easyBookingIcon : undefined}
            onClick={() => onSelect?.(flight)}
          >
            {actionLabel}
          </Button>
          {/* Every status, even closed flights: the dashboard is read only (Q7). */}
          <Link to={dashboardPath(flight.id)} className={`text-sm ${TEXT_LINK_CLASS}`}>
            Ver ocupación
          </Link>
        </div>
      </div>
    </article>
  );
}
