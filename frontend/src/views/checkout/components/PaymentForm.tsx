import { useId } from 'react';
import { contactEmailError, paymentErrors, type PaymentInput } from '@skysworn/shared';
import { BrandIcon } from '../../../components/ui/BrandIcon';
import { Input } from '../../../components/ui/Input';
import { formatCardNumber, formatExpiry } from '../cardFormat';
import type { PaymentFieldErrors } from '../serverErrors';
import { useTouched } from './useTouched';

type Field = keyof PaymentInput | 'contactEmail';

export interface PaymentFormProps {
  contactEmail: string;
  payment: PaymentInput;
  /** Expiry is checked against this instant (the server clock). */
  now: Date;
  /** Errors the API returned; shown until the next edit. */
  serverErrors?: PaymentFieldErrors;
  /** Show every error now, touched or not. */
  revealErrors?: boolean;
  onContactEmailChange: (contactEmail: string) => void;
  onPaymentChange: (payment: PaymentInput) => void;
}

export function PaymentForm({
  contactEmail,
  payment,
  now,
  serverErrors = {},
  revealErrors = false,
  onContactEmailChange,
  onPaymentChange,
}: PaymentFormProps) {
  const titleId = useId();
  const { touch, shown } = useTouched<Field>(revealErrors);
  const errors = paymentErrors(payment, now);
  const update = (changes: Partial<PaymentInput>) => onPaymentChange({ ...payment, ...changes });

  return (
    <section
      aria-labelledby={titleId}
      className="flex flex-col gap-4 rounded-sw-lg border border-sw-border bg-sw-white p-4 shadow-sw-card sm:p-6"
    >
      <h2 id={titleId} className="font-heading text-xl font-bold text-sw-charcoal">
        Pago
      </h2>
      <p
        role="note"
        className="flex items-center gap-2 rounded-sw-md bg-sw-ivory px-3 py-2 text-sm font-semibold text-sw-charcoal"
      >
        <BrandIcon name="lock" className="h-5 w-5 text-sw-red" />
        Pago simulado — no se realizará ningún cargo real
      </p>
      <Input
        label="Correo de contacto"
        type="email"
        autoComplete="email"
        value={contactEmail}
        error={shown('contactEmail', contactEmailError(contactEmail)) ?? serverErrors.contactEmail}
        onChange={(event) => onContactEmailChange(event.target.value)}
        onBlur={() => touch('contactEmail')}
      />
      <Input
        label="Titular de la tarjeta"
        autoComplete="cc-name"
        value={payment.cardHolder}
        error={shown('cardHolder', errors.cardHolder) ?? serverErrors.cardHolder}
        onChange={(event) => update({ cardHolder: event.target.value })}
        onBlur={() => touch('cardHolder')}
      />
      <Input
        label="Número de tarjeta"
        inputMode="numeric"
        autoComplete="cc-number"
        value={payment.cardNumber}
        error={shown('cardNumber', errors.cardNumber) ?? serverErrors.cardNumber}
        onChange={(event) => update({ cardNumber: formatCardNumber(event.target.value) })}
        onBlur={() => touch('cardNumber')}
      />
      <div className="grid grid-cols-2 gap-4">
        <Input
          label="Vencimiento (MM/AA)"
          inputMode="numeric"
          autoComplete="cc-exp"
          placeholder="MM/AA"
          value={payment.expiry}
          error={shown('expiry', errors.expiry) ?? serverErrors.expiry}
          onChange={(event) => update({ expiry: formatExpiry(event.target.value) })}
          onBlur={() => touch('expiry')}
        />
        <Input
          label="CVV"
          inputMode="numeric"
          autoComplete="cc-csc"
          maxLength={4}
          value={payment.cvv}
          error={shown('cvv', errors.cvv) ?? serverErrors.cvv}
          onChange={(event) => update({ cvv: event.target.value.replace(/\D/g, '') })}
          onBlur={() => touch('cvv')}
        />
      </div>
    </section>
  );
}
