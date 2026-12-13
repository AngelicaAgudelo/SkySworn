import { useId } from 'react';
import { Button } from '../../../components/ui/Button';
import { formatPrice } from '../../flights/format';
import type { CheckoutTotals } from '../checkoutForm';

export interface CheckoutSummaryPanelProps {
  totals: CheckoutTotals;
  /** The form is incomplete, a lock was lost or the flight was cancelled. */
  payDisabled: boolean;
}

const ROW = 'flex items-baseline justify-between gap-4 text-sm text-sw-charcoal';

export function CheckoutSummaryPanel({ totals, payDisabled }: CheckoutSummaryPanelProps) {
  const titleId = useId();
  return (
    <section
      aria-labelledby={titleId}
      className="flex flex-col gap-3 rounded-sw-lg border border-sw-border bg-sw-white p-4 shadow-sw-card lg:gap-4 lg:p-6"
    >
      <h2 id={titleId} className="font-heading text-lg font-bold text-sw-charcoal">
        Resumen de compra
      </h2>
      <p data-testid="seats-subtotal" className={ROW}>
        <span>Asientos ({totals.seatCount})</span>{' '}
        <span className="tabular-nums">{formatPrice(totals.seatsSubtotal)}</span>
      </p>
      <p data-testid="baggage-subtotal" className={ROW}>
        <span>Maletas adicionales ({totals.bagCount})</span>{' '}
        <span className="tabular-nums">{formatPrice(totals.baggageSubtotal)}</span>
      </p>
      <p
        data-testid="checkout-total"
        className="flex items-baseline justify-between gap-4 border-t border-sw-border pt-3"
      >
        <span className="font-heading font-semibold text-sw-charcoal">Total</span>{' '}
        <span className="font-heading text-xl font-bold tabular-nums text-sw-red">
          {formatPrice(totals.total)}
        </span>
      </p>
      {/* S1 is read-only: the purchase is sent from S2 on. */}
      <Button disabled={payDisabled} className="w-full">
        Confirmar y pagar
      </Button>
    </section>
  );
}
