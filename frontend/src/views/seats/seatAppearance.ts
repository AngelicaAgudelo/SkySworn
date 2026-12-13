import { SeatClass, SeatStatus, type SeatDTO } from '@skysworn/shared';

export type SeatAppearance = 'available' | 'mine' | 'other' | 'booked';

export const APPEARANCE_LABELS: Record<SeatAppearance, string> = {
  available: 'Disponible',
  mine: 'Seleccionado por ti',
  other: 'Bloqueado por otro pasajero',
  booked: 'Ocupado',
};

export const SEAT_CLASS_LABELS: Record<SeatClass, string> = {
  [SeatClass.BUSINESS]: 'Business',
  [SeatClass.ECONOMY]: 'Economy',
};

/** `myLockHash` is `hashSessionId` of this tab's session; without it every lock belongs to others. */
export function seatAppearance(seat: SeatDTO, myLockHash?: string): SeatAppearance {
  if (seat.status === SeatStatus.BOOKED) return 'booked';
  if (seat.status === SeatStatus.AVAILABLE) return 'available';
  return myLockHash !== undefined && seat.lockedBy === myLockHash ? 'mine' : 'other';
}
