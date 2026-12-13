import { BrandIcon } from '../../../components/ui/BrandIcon';
import type { SeatAppearance } from '../seatAppearance';
import { APPEARANCE_STYLES, SEAT_SHAPE } from './seatStyles';

export function SeatGlyphContent({ appearance }: { appearance: SeatAppearance }) {
  if (appearance === 'mine') return <span aria-hidden="true">✓</span>;
  if (appearance === 'other') return <BrandIcon name="lock" className="h-4 w-4" />;
  return null;
}

/** A non-interactive seat sample, e.g. for the legend. */
export function SeatSwatch({ appearance }: { appearance: SeatAppearance }) {
  return (
    <span
      data-testid="seat-swatch"
      data-appearance={appearance}
      className={`${SEAT_SHAPE} h-7 w-7 ${APPEARANCE_STYLES[appearance]}`}
    >
      <SeatGlyphContent appearance={appearance} />
    </span>
  );
}
