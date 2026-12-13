import type { SeatDTO } from '@skysworn/shared';
import { Button } from '../../../components/ui/Button';
import { formatPrice } from '../../flights/format';
import { SEAT_CLASS_LABELS } from '../seatAppearance';

/** COP has no cents: each seat price is rounded once, and the total adds those prices. */
function seatPrice(basePrice: number, seat: SeatDTO): number {
  return Math.round(basePrice * seat.priceModifier);
}

export interface LockSummaryPanelProps {
  /** This session's seats, in cabin order. */
  seats: SeatDTO[];
  passengers: number;
  basePrice: number;
  onContinue: () => void;
}

export function LockSummaryPanel({
  seats,
  passengers,
  basePrice,
  onContinue,
}: LockSummaryPanelProps) {
  const total = seats.reduce((sum, seat) => sum + seatPrice(basePrice, seat), 0);
  return (
    <section
      aria-label="Tu selección"
      className="flex flex-col gap-4 rounded-sw-lg border border-sw-border bg-sw-white p-4 shadow-sw-card sm:p-6"
    >
      <p data-testid="selection-progress" className="text-sm text-sw-charcoal">
        Asientos seleccionados:{' '}
        <span className="font-heading font-bold tabular-nums">
          {seats.length} de {passengers}
        </span>
      </p>
      {seats.length > 0 && (
        <ul className="flex flex-col divide-y divide-sw-border">
          {seats.map((seat) => (
            <li key={seat.id} className="flex items-center justify-between gap-4 py-2 text-sm">
              <span className="font-semibold text-sw-charcoal">
                {seat.seatNumber} — {SEAT_CLASS_LABELS[seat.seatClass]}
              </span>
              <span className="tabular-nums text-sw-charcoal">
                {formatPrice(seatPrice(basePrice, seat))}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p
        data-testid="selection-total"
        className="flex items-baseline justify-between gap-4 border-t border-sw-border pt-3"
      >
        <span className="font-heading font-semibold text-sw-charcoal">Total</span>
        <span className="font-heading text-xl font-bold tabular-nums text-sw-red">
          {formatPrice(total)}
        </span>
      </p>
      <Button disabled={seats.length !== passengers} onClick={onContinue} className="w-full">
        Continuar al pago
      </Button>
    </section>
  );
}
