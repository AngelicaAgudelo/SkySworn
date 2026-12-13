import { APPEARANCE_LABELS, type SeatAppearance } from '../seatAppearance';
import { SeatSwatch } from './SeatGlyph';

const ORDER: SeatAppearance[] = ['available', 'mine', 'other', 'booked'];

export function SeatLegend() {
  return (
    <ul aria-label="Leyenda de asientos" className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
      {ORDER.map((appearance) => (
        <li key={appearance} className="inline-flex items-center gap-2">
          <SeatSwatch appearance={appearance} />
          <span>{APPEARANCE_LABELS[appearance]}</span>
        </li>
      ))}
    </ul>
  );
}
