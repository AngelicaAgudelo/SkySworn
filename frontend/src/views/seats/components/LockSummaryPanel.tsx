import type { SeatDTO } from '@skysworn/shared';
import { Button } from '../../../components/ui/Button';
import { formatPrice } from '../../flights/format';
import { SEAT_CLASS_LABELS } from '../seatAppearance';
import { LockCountdown } from './LockCountdown';

const TEXT_ACTION =
  'rounded-sw-sm font-heading font-semibold text-sw-red transition-colors hover:bg-sw-ivory focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sw-orange disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent';

/** COP has no cents: each seat price is rounded once, and the total adds those prices. */
function seatPrice(basePrice: number, seat: SeatDTO): number {
  return Math.round(basePrice * seat.priceModifier);
}

export interface LockSummaryPanelProps {
  /** This session's seats, in cabin order. */
  seats: SeatDTO[];
  passengers: number;
  basePrice: number;
  /** Seats with a request in flight: their controls wait for it. */
  pendingSeatIds: ReadonlySet<string>;
  /** Every control stays still, e.g. the flight was cancelled. */
  disabled?: boolean;
  onRelease: (seat: SeatDTO) => void;
  onReleaseAll: () => void;
  onContinue: () => void;
}

export function LockSummaryPanel({
  seats,
  passengers,
  basePrice,
  pendingSeatIds,
  disabled = false,
  onRelease,
  onReleaseAll,
  onContinue,
}: LockSummaryPanelProps) {
  const total = seats.reduce((sum, seat) => sum + seatPrice(basePrice, seat), 0);
  const busy = seats.some((seat) => pendingSeatIds.has(seat.id));
  // Spec §5: the countdown follows the lock that expires first.
  const nearestExpiry = seats
    .map((seat) => seat.lockExpiresAt)
    .filter((expiresAt): expiresAt is string => expiresAt !== null)
    .sort((a, b) => Date.parse(a) - Date.parse(b))[0];
  return (
    <section
      aria-label="Tu selección"
      className="flex flex-col gap-3 rounded-sw-lg border border-sw-border bg-sw-white p-3 shadow-sw-card sm:p-4 lg:gap-4 lg:p-6"
    >
      <p data-testid="selection-progress" className="text-sm text-sw-charcoal">
        Asientos seleccionados:{' '}
        <span className="font-heading font-bold tabular-nums">
          {seats.length} de {passengers}
        </span>
      </p>
      {nearestExpiry && <LockCountdown expiresAt={nearestExpiry} />}
      {seats.length > 0 && (
        <ul className="flex max-h-28 flex-col divide-y divide-sw-border overflow-y-auto lg:max-h-none">
          {seats.map((seat) => (
            <li key={seat.id} className="flex items-center justify-between gap-4 py-2 text-sm">
              <span className="font-semibold text-sw-charcoal">
                {seat.seatNumber} — {SEAT_CLASS_LABELS[seat.seatClass]}
              </span>
              <span className="flex items-center gap-2">
                <span className="tabular-nums text-sw-charcoal">
                  {formatPrice(seatPrice(basePrice, seat))}
                </span>
                <button
                  type="button"
                  aria-label={`Liberar asiento ${seat.seatNumber}`}
                  title={`Liberar asiento ${seat.seatNumber}`}
                  disabled={disabled || pendingSeatIds.has(seat.id)}
                  aria-busy={pendingSeatIds.has(seat.id) || undefined}
                  onClick={() => onRelease(seat)}
                  className={`${TEXT_ACTION} flex h-8 w-8 items-center justify-center text-xl leading-none`}
                >
                  ×
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {seats.length > 0 && (
        <button
          type="button"
          disabled={disabled || busy}
          onClick={onReleaseAll}
          className={`${TEXT_ACTION} -mt-2 self-end px-2 py-1 text-sm`}
        >
          Liberar todos
        </button>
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
      <Button
        disabled={disabled || seats.length !== passengers || busy}
        onClick={onContinue}
        className="w-full"
      >
        Continuar al pago
      </Button>
    </section>
  );
}
