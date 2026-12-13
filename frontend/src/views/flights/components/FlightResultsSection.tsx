import { useId } from 'react';
import type { FlightDTO } from '@skysworn/shared';
import { formatDayLabel } from '../format';
import { EmptyResults } from './EmptyResults';
import { FlightCard } from './FlightCard';
import { FlightCardSkeleton } from './FlightCardSkeleton';

const SKELETON_COUNT = 3;

export interface FlightResultsSectionProps {
  title: string;
  origin: string;
  destination: string;
  day: string;
  /** `null` while the search is in flight. */
  flights: FlightDTO[] | null;
  emptyMessage: string;
  emptySuggestion: string;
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
  emptySuggestion,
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
      {flights === null ? (
        <ul className="flex flex-col gap-3">
          {Array.from({ length: SKELETON_COUNT }, (_, i) => (
            <li key={i}>
              <FlightCardSkeleton />
            </li>
          ))}
        </ul>
      ) : flights.length === 0 ? (
        <EmptyResults message={emptyMessage} suggestion={emptySuggestion} />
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
