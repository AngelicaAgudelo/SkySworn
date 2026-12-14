/** COP has no cents: each seat is rounded once, and totals add those rounded prices. */
export function seatPrice(basePrice: number, priceModifier: number): number {
  return Math.round(basePrice * priceModifier);
}
