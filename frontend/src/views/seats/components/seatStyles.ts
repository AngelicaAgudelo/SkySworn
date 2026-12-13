import type { SeatAppearance } from '../seatAppearance';

export const SEAT_SIZE = 'h-9 w-9 sm:h-10 sm:w-10';

export const APPEARANCE_STYLES: Record<SeatAppearance, string> = {
  available: 'border-sw-muted bg-sw-ivory text-sw-charcoal',
  mine: 'border-sw-coral bg-sw-coral text-sw-white',
  other: 'border-sw-peach bg-sw-peach text-sw-charcoal',
  booked: 'border-sw-neutral bg-sw-neutral text-sw-muted',
};

export const SEAT_SHAPE =
  'inline-flex items-center justify-center rounded-t-sw-md rounded-b-sw-sm border font-heading text-sm font-bold';
