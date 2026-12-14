/** In-app paths; the passengers count travels in the query so a reload keeps it. */
export function seatMapPath(flightId: string, passengers: number): string {
  return `/flights/${encodeURIComponent(flightId)}/seats?passengers=${passengers}`;
}

export function checkoutPath(flightId: string, passengers: number): string {
  return `/flights/${encodeURIComponent(flightId)}/checkout?passengers=${passengers}`;
}

export function bookingPath(pnrCode: string): string {
  return `/bookings/${encodeURIComponent(pnrCode)}`;
}

export function dashboardPath(flightId: string): string {
  return `/flights/${encodeURIComponent(flightId)}/dashboard`;
}
