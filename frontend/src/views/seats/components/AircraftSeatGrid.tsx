import { useId } from 'react';
import type { SeatDTO } from '@skysworn/shared';
import { formatSurcharge } from '../../flights/format';
import { SEAT_CLASS_LABELS, seatAppearance } from '../seatAppearance';
import { SeatButton } from './SeatButton';

const LEFT = ['A', 'B', 'C'];
const RIGHT = ['D', 'E', 'F'];

/** Row number, A B C, aisle, D E F. */
const ROW_GRID =
  'grid grid-cols-[1.5rem_repeat(3,2.25rem)_1.25rem_repeat(3,2.25rem)] items-center justify-center gap-1.5 sm:grid-cols-[1.75rem_repeat(3,2.5rem)_1.75rem_repeat(3,2.5rem)] sm:gap-2';

interface Row {
  number: number;
  seats: Map<string, SeatDTO>;
}

interface Section {
  seatClass: SeatDTO['seatClass'];
  priceModifier: number;
  rows: Row[];
}

/** Seats arrive ordered by row and column; consecutive rows of one class form a section. */
function toSections(seats: SeatDTO[]): Section[] {
  const sections: Section[] = [];
  for (const seat of seats) {
    let section = sections.at(-1);
    if (section?.seatClass !== seat.seatClass) {
      section = { seatClass: seat.seatClass, priceModifier: seat.priceModifier, rows: [] };
      sections.push(section);
    }
    let row = section.rows.at(-1);
    if (row?.number !== seat.rowNumber) {
      row = { number: seat.rowNumber, seats: new Map() };
      section.rows.push(row);
    }
    row.seats.set(seat.columnLetter, seat);
  }
  return sections;
}

function sectionTitle(section: Section): string {
  const name = SEAT_CLASS_LABELS[section.seatClass];
  return section.priceModifier > 1
    ? `${name} · recargo ${formatSurcharge(section.priceModifier)}`
    : name;
}

export interface AircraftSeatGridProps {
  seats: SeatDTO[];
  myLockHash?: string;
  /** Ids of the seats whose lock request is in flight. */
  pendingSeatIds?: ReadonlySet<string>;
  /** Seats another passenger just changed. */
  highlightedSeatIds?: ReadonlySet<string>;
  /** Every seat stays still, e.g. the flight was cancelled. */
  disabled?: boolean;
  onSelect?: (seat: SeatDTO) => void;
}

export function AircraftSeatGrid({
  seats,
  myLockHash,
  pendingSeatIds,
  highlightedSeatIds,
  disabled = false,
  onSelect,
}: AircraftSeatGridProps) {
  const idPrefix = useId();
  const renderSeat = (row: Row, column: string) => {
    const seat = row.seats.get(column);
    if (!seat) return <span key={column} data-column={column} />;
    return (
      <SeatButton
        key={column}
        seat={seat}
        appearance={seatAppearance(seat, myLockHash)}
        pending={pendingSeatIds?.has(seat.id)}
        highlighted={highlightedSeatIds?.has(seat.id)}
        disabled={disabled}
        onSelect={onSelect}
      />
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <div
        data-testid="seat-columns"
        aria-hidden="true"
        className={`${ROW_GRID} font-heading text-sm font-semibold text-sw-muted`}
      >
        <span />
        {LEFT.map((c) => (
          <span key={c} className="text-center">
            {c}
          </span>
        ))}
        <span data-column="aisle" />
        {RIGHT.map((c) => (
          <span key={c} className="text-center">
            {c}
          </span>
        ))}
      </div>
      {toSections(seats).map((section, index) => {
        const headingId = `${idPrefix}-section-${index}`;
        return (
          <section key={headingId} aria-labelledby={headingId} className="flex flex-col gap-2">
            <h2
              id={headingId}
              className="flex items-center gap-3 font-heading text-sm font-semibold text-sw-charcoal after:h-px after:flex-1 after:bg-sw-peach"
            >
              {sectionTitle(section)}
            </h2>
            {section.rows.map((row) => (
              <div
                key={row.number}
                role="group"
                aria-label={`Fila ${row.number}`}
                className={ROW_GRID}
              >
                <span
                  aria-hidden="true"
                  className="text-center text-xs font-semibold text-sw-muted"
                >
                  {row.number}
                </span>
                {LEFT.map((column) => renderSeat(row, column))}
                <span data-column="aisle" />
                {RIGHT.map((column) => renderSeat(row, column))}
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}
