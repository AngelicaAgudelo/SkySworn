import type { SeatDTO } from '@skysworn/shared';
import { APPEARANCE_LABELS, SEAT_CLASS_LABELS, type SeatAppearance } from '../seatAppearance';
import { SeatGlyphContent } from './SeatGlyph';
import { APPEARANCE_STYLES, SEAT_SHAPE, SEAT_SIZE } from './seatStyles';

const INTERACTION: Record<SeatAppearance, string> = {
  available: 'hover:border-sw-orange hover:bg-sw-peach',
  mine: 'hover:-translate-y-px',
  other: 'cursor-not-allowed',
  booked: 'cursor-not-allowed',
};

export interface SeatButtonProps {
  seat: SeatDTO;
  appearance: SeatAppearance;
  /** Its lock request is in flight: no second click (spec §5). */
  pending?: boolean;
  onSelect?: (seat: SeatDTO) => void;
}

export function SeatButton({ seat, appearance, pending = false, onSelect }: SeatButtonProps) {
  const label = `Asiento ${seat.seatNumber}, ${SEAT_CLASS_LABELS[seat.seatClass]}, ${APPEARANCE_LABELS[appearance].toLowerCase()}`;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      data-column={seat.columnLetter}
      data-appearance={appearance}
      disabled={pending || appearance === 'booked' || appearance === 'other'}
      aria-busy={pending || undefined}
      onClick={() => onSelect?.(seat)}
      className={`${SEAT_SHAPE} ${SEAT_SIZE} transition-[background-color,border-color,transform] duration-300 ${APPEARANCE_STYLES[appearance]} ${pending ? 'cursor-wait opacity-60' : INTERACTION[appearance]}`}
    >
      <SeatGlyphContent appearance={appearance} />
    </button>
  );
}
