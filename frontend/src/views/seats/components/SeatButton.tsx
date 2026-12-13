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

function interaction(appearance: SeatAppearance, pending: boolean, disabled: boolean): string {
  if (pending) return 'cursor-wait opacity-60';
  if (disabled) return 'cursor-not-allowed';
  return INTERACTION[appearance];
}

export interface SeatButtonProps {
  seat: SeatDTO;
  appearance: SeatAppearance;
  /** Its lock request is in flight: no second click (spec §5). */
  pending?: boolean;
  /** The whole map is closed, e.g. the flight was cancelled. */
  disabled?: boolean;
  /** Briefly set after another passenger changed it (spec §5). */
  highlighted?: boolean;
  onSelect?: (seat: SeatDTO) => void;
}

export function SeatButton({
  seat,
  appearance,
  pending = false,
  disabled = false,
  highlighted = false,
  onSelect,
}: SeatButtonProps) {
  const label = `Asiento ${seat.seatNumber}, ${SEAT_CLASS_LABELS[seat.seatClass]}, ${APPEARANCE_LABELS[appearance].toLowerCase()}`;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      data-column={seat.columnLetter}
      data-appearance={appearance}
      data-highlighted={highlighted || undefined}
      disabled={disabled || pending || appearance === 'booked' || appearance === 'other'}
      aria-busy={pending || undefined}
      onClick={() => onSelect?.(seat)}
      className={`${SEAT_SHAPE} ${SEAT_SIZE} transition-[background-color,border-color,box-shadow,transform] duration-300 ${APPEARANCE_STYLES[appearance]} ${interaction(appearance, pending, disabled)} ${highlighted ? 'ring-2 ring-sw-orange ring-offset-2' : 'ring-0'}`}
    >
      <SeatGlyphContent appearance={appearance} />
    </button>
  );
}
