import type { FlightDTO } from '@skysworn/shared';
import { Button } from '../../../components/ui/Button';
import { dayOffset, formatDuration, formatPrice, formatSeats, formatTime } from '../format';

export interface FlightCardProps {
  flight: FlightDTO;
  onSelect?: (flight: FlightDTO) => void;
}

/** Tarjeta de resultado enfocada en decisión rápida: horario, duración, cupos y precio. */
export function FlightCard({ flight, onSelect }: FlightCardProps) {
  const offset = dayOffset(flight.departureTime, flight.arrivalTime);

  return (
    <article
      aria-label={`Vuelo ${flight.flightNumber}`}
      className="flex flex-col gap-4 rounded-sw-md border border-sw-border bg-sw-white p-4 shadow-sw-card sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex flex-1 flex-col gap-2">
        <div className="flex items-center gap-3">
          <div className="text-center">
            <p className="font-heading text-2xl font-bold">{formatTime(flight.departureTime)}</p>
            <p className="text-sm font-medium text-sw-muted">{flight.origin}</p>
          </div>
          <div className="flex flex-1 flex-col items-center px-2 text-xs text-sw-muted">
            <span>{formatDuration(flight.departureTime, flight.arrivalTime)}</span>
            <span aria-hidden="true" className="my-1 h-px w-full bg-sw-peach" />
            <span>Directo</span>
          </div>
          <div className="text-center">
            <p className="font-heading text-2xl font-bold">
              {formatTime(flight.arrivalTime)}
              {offset > 0 && (
                <sup className="ml-0.5 text-xs font-semibold text-sw-orange">+{offset}</sup>
              )}
            </p>
            <p className="text-sm font-medium text-sw-muted">{flight.destination}</p>
          </div>
        </div>
        <p className="flex flex-wrap gap-x-3 text-xs text-sw-muted">
          <span className="font-semibold text-sw-charcoal">{flight.flightNumber}</span>
          <span>Hora local (Colombia)</span>
          <span>{formatSeats(flight.availableSeats)}</span>
        </p>
      </div>

      <div className="flex items-center justify-between gap-4 border-t border-sw-border pt-3 sm:flex-col sm:items-end sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0">
        <div className="sm:text-right">
          <p className="text-xs text-sw-muted">Tarifa desde</p>
          <p data-testid="flight-price" className="font-heading text-xl font-bold text-sw-red">
            {formatPrice(flight.basePrice)}
          </p>
        </div>
        <Button onClick={() => onSelect?.(flight)}>Seleccionar</Button>
      </div>
    </article>
  );
}
