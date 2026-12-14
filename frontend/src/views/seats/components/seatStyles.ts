import type { SeatAppearance } from '../seatAppearance';

export const SEAT_SIZE = 'h-9 w-9 sm:h-10 sm:w-10';

/** The fill of each seat state; the occupancy dashboard paints its bars with it (HU4 Q15). */
export const APPEARANCE_FILL: Record<SeatAppearance, string> = {
  available: 'bg-sw-ivory',
  mine: 'bg-sw-coral',
  other: 'bg-sw-peach',
  booked: 'bg-sw-neutral',
};

export const APPEARANCE_STYLES: Record<SeatAppearance, string> = {
  available: `border-sw-muted ${APPEARANCE_FILL.available} text-sw-charcoal`,
  mine: `border-sw-coral ${APPEARANCE_FILL.mine} text-sw-white`,
  other: `border-sw-peach ${APPEARANCE_FILL.other} text-sw-charcoal`,
  booked: `border-sw-neutral ${APPEARANCE_FILL.booked} text-sw-muted`,
};

export const SEAT_SHAPE =
  'inline-flex items-center justify-center rounded-t-sw-md rounded-b-sw-sm border font-heading text-sm font-bold';
