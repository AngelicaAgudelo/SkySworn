const seatList = new Intl.ListFormat('es', { type: 'conjunction' });

/** `['1A', '1B']` → `1A y 1B`. */
export function formatSeatList(seatNumbers: string[]): string {
  return seatList.format(seatNumbers);
}

export function expiryMessage(seatNumbers: string[]): string {
  return seatNumbers.length === 1
    ? `Se venció el tiempo de reserva del asiento ${seatNumbers[0]}`
    : `Se venció el tiempo de reserva de los asientos ${formatSeatList(seatNumbers)}`;
}

/** A lock that ended for any other reason: released elsewhere or now held by someone else. */
export function lostLockMessage(seatNumbers: string[]): string {
  return seatNumbers.length === 1
    ? `Ya no tienes reservado el asiento ${seatNumbers[0]}`
    : `Ya no tienes reservados los asientos ${formatSeatList(seatNumbers)}`;
}
