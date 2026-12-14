import { useId } from 'react';
import { seatPrice, type SeatDTO } from '@skysworn/shared';
import { BrandIcon } from '../../../components/ui/BrandIcon';
import { Input } from '../../../components/ui/Input';
import { SegmentedControl, type SegmentedOption } from '../../../components/ui/SegmentedControl';
import { formatPrice } from '../../flights/format';
import { SEAT_CLASS_LABELS } from '../../seats/seatAppearance';
import { passengerErrors, type PassengerDraft, type PassengerErrors } from '../checkoutForm';
import { useTouched } from './useTouched';

/** 0 to MAX_EXTRA_BAGGAGE bags. */
type BaggageValue = '0' | '1' | '2';

const BAGGAGE_OPTIONS: readonly SegmentedOption<BaggageValue>[] = [
  { value: '0', label: 'Sin maletas' },
  { value: '1', label: '1 maleta' },
  { value: '2', label: '2 maletas' },
];

export interface PassengerFormCardProps {
  seat: SeatDTO;
  basePrice: number;
  extraBaggageFeeCop: number;
  passenger: PassengerDraft;
  /** Errors the API returned for this passenger; shown until the next edit. */
  serverErrors?: PassengerErrors;
  /** Show every error now, touched or not. */
  revealErrors?: boolean;
  onChange: (passenger: PassengerDraft) => void;
}

export function PassengerFormCard({
  seat,
  basePrice,
  extraBaggageFeeCop,
  passenger,
  serverErrors = {},
  revealErrors = false,
  onChange,
}: PassengerFormCardProps) {
  const titleId = useId();
  const { touch, shown } = useTouched<'fullName' | 'documentNumber'>(revealErrors);
  const errors = passengerErrors(passenger);
  const update = (changes: Partial<PassengerDraft>) => onChange({ ...passenger, ...changes });

  return (
    <section
      aria-labelledby={titleId}
      className="flex flex-col gap-4 rounded-sw-lg border border-sw-border bg-sw-white p-4 shadow-sw-card sm:p-6"
    >
      <div className="flex items-baseline justify-between gap-4">
        <h3 id={titleId} className="font-heading text-lg font-bold text-sw-charcoal">
          {seat.seatNumber} — {SEAT_CLASS_LABELS[seat.seatClass]}
        </h3>
        <span className="tabular-nums text-sw-charcoal">
          {formatPrice(seatPrice(basePrice, seat.priceModifier))}
        </span>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Nombre completo"
          autoComplete="name"
          value={passenger.fullName}
          error={shown('fullName', errors.fullName) ?? serverErrors.fullName}
          onChange={(event) => update({ fullName: event.target.value })}
          onBlur={() => touch('fullName')}
        />
        <Input
          label="Número de documento"
          autoComplete="off"
          value={passenger.documentNumber}
          error={shown('documentNumber', errors.documentNumber) ?? serverErrors.documentNumber}
          onChange={(event) => update({ documentNumber: event.target.value })}
          onBlur={() => touch('documentNumber')}
        />
      </div>
      <div className="flex flex-col items-start gap-2">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-sw-charcoal">
          <BrandIcon name="luggage" className="h-5 w-5 text-sw-red" />
          <span className="font-medium">Equipaje adicional</span>
          <span data-testid="baggage-fee" className="text-sw-muted">
            {formatPrice(extraBaggageFeeCop)} por maleta de 23 kg
          </span>
        </p>
        <SegmentedControl
          label="Equipaje adicional"
          options={BAGGAGE_OPTIONS}
          value={String(passenger.extraBaggageCount) as BaggageValue}
          onChange={(value) => update({ extraBaggageCount: Number(value) })}
        />
      </div>
    </section>
  );
}
