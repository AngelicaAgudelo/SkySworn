import { useId } from 'react';
import type { FlightDTO } from '@skysworn/shared';
import { formatDayLabel } from '../format';
import { FlightCard } from './FlightCard';

export interface FlightResultsSectionProps {
  title: string;
  origin: string;
  destination: string;
  day: string;
  flights: FlightDTO[];
  emptyMessage: string;
  onSelect?: (flight: FlightDTO) => void;
  highlightedIds?: ReadonlySet<string>;
}

export function FlightResultsSection({
  title,
  origin,
  destination,
  day,
  flights,
  emptyMessage,
  onSelect,
  highlightedIds,
}: FlightResultsSectionProps) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-sw-border pb-2">
        <h2 id={headingId} className="text-xl font-bold text-sw-charcoal">
          {title}
        </h2>
        <p className="text-sm text-sw-muted">
          {origin} → {destination} · {formatDayLabel(day)}
        </p>
      </header>
      {flights.length === 0 ? (
        <p className="rounded-sw-md bg-sw-white p-4 text-sw-muted shadow-sw-card">{emptyMessage}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {flights.map((flight) => (
            <li key={flight.id}>
              <FlightCard
                flight={flight}
                onSelect={onSelect}
                highlighted={highlightedIds?.has(flight.id)}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
