import { useId } from 'react';
import { Button } from '../../../components/ui/Button';
import { TEXT_LINK_CLASS } from '../../../components/ui/buttonStyles';
import { formatPrice } from '../../flights/format';
import { LockCountdown } from '../../seats/components/LockCountdown';
import type { CheckoutTotals } from '../checkoutForm';

export interface CheckoutSummaryPanelProps {
  totals: CheckoutTotals;
  /** The lock that expires first (spec §5), on the server clock. */
  expiresAt: string | undefined;
  /** A lock was lost or the flight was cancelled: an alert above already says why. */
  payBlocked: boolean;
  /** Fields that still fail validation; the button stays disabled and says so. */
  missingFields: number;
  /** The purchase request is in flight. */
  submitting: boolean;
  submitError: string | undefined;
  onRevealMissing: () => void;
  onPay: () => void;
}

const ROW = 'flex items-baseline justify-between gap-4 text-sm text-sw-charcoal';

const missingLabel = (count: number) => (count === 1 ? 'Falta 1 dato' : `Faltan ${count} datos`);

export function CheckoutSummaryPanel({
  totals,
  expiresAt,
  payBlocked,
  missingFields,
  submitting,
  submitError,
  onRevealMissing,
  onPay,
}: CheckoutSummaryPanelProps) {
  const titleId = useId();
  const hintId = useId();
  const showHint = !payBlocked && missingFields > 0;
  return (
    <section
      aria-labelledby={titleId}
      className="flex flex-col gap-2 rounded-sw-lg border border-sw-border bg-sw-white p-4 shadow-sw-card sm:p-6 lg:gap-4"
    >
      <h2
        id={titleId}
        className="sr-only font-heading text-lg font-bold text-sw-charcoal lg:not-sr-only"
      >
        Resumen de compra
      </h2>
      {expiresAt && <LockCountdown expiresAt={expiresAt} />}
      <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2 lg:grid-cols-1 lg:gap-y-4 lg:border-t lg:border-sw-border lg:pt-4">
        <p data-testid="seats-subtotal" className={ROW}>
          <span>Asientos ({totals.seatCount})</span>{' '}
          <span className="tabular-nums">{formatPrice(totals.seatsSubtotal)}</span>
        </p>
        <p data-testid="baggage-subtotal" className={ROW}>
          <span>Maletas adicionales ({totals.bagCount})</span>{' '}
          <span className="tabular-nums">{formatPrice(totals.baggageSubtotal)}</span>
        </p>
      </div>
      <p
        data-testid="checkout-total"
        className="flex items-baseline justify-between gap-4 border-t border-sw-border pt-2 lg:pt-3"
      >
        <span className="font-heading font-semibold text-sw-charcoal">Total</span>{' '}
        <span className="font-heading text-xl font-bold tabular-nums text-sw-red">
          {formatPrice(totals.total)}
        </span>
      </p>
      <Button
        disabled={payBlocked || missingFields > 0 || submitting}
        aria-busy={submitting}
        aria-describedby={showHint ? hintId : undefined}
        className="w-full"
        onClick={onPay}
      >
        Confirmar y pagar
      </Button>
      {showHint && (
        <button
          type="button"
          id={hintId}
          className={`self-center text-sm ${TEXT_LINK_CLASS}`}
          onClick={onRevealMissing}
        >
          {missingLabel(missingFields)}
        </button>
      )}
      {submitError && (
        <p role="alert" className="text-sm font-semibold text-sw-red">
          {submitError}
        </p>
      )}
    </section>
  );
}
