import type { PaymentInput } from '@skysworn/shared';
import type { PassengerErrors } from './checkoutForm';

/** API field errors of a 400, by path: `passengers.0.fullName`, `payment.expiry`, `contactEmail`. */
export type FieldErrors = ReadonlyMap<string, string>;

export type PaymentFieldErrors = Partial<Record<keyof PaymentInput | 'contactEmail', string>>;

/** The passenger at `index` of the request, which follows the order of the cards. */
export function passengerFieldErrors(errors: FieldErrors, index: number): PassengerErrors {
  const result: PassengerErrors = {};
  for (const field of ['fullName', 'documentNumber'] as const) {
    const message = errors.get(`passengers.${index}.${field}`);
    if (message) result[field] = message;
  }
  return result;
}

export function paymentFieldErrors(errors: FieldErrors): PaymentFieldErrors {
  const result: PaymentFieldErrors = {};
  const contactEmail = errors.get('contactEmail');
  if (contactEmail) result.contactEmail = contactEmail;
  for (const field of ['cardHolder', 'cardNumber', 'expiry', 'cvv'] as const) {
    const message = errors.get(`payment.${field}`);
    if (message) result[field] = message;
  }
  return result;
}
