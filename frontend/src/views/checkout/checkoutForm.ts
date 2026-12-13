import {
  contactEmailError,
  documentNumberError,
  fullNameError,
  paymentErrors,
  seatPrice,
  type BookingPassengerInput,
  type PaymentInput,
  type SeatDTO,
} from '@skysworn/shared';

export type PassengerDraft = Omit<BookingPassengerInput, 'seatId'>;

export const EMPTY_PASSENGER: PassengerDraft = {
  fullName: '',
  documentNumber: '',
  extraBaggageCount: 0,
};

export const EMPTY_PAYMENT: PaymentInput = { cardHolder: '', cardNumber: '', expiry: '', cvv: '' };

export type PassengerErrors = Partial<Record<'fullName' | 'documentNumber', string>>;

export function passengerErrors(passenger: PassengerDraft): PassengerErrors {
  const errors: PassengerErrors = {};
  const fullName = fullNameError(passenger.fullName);
  const documentNumber = documentNumberError(passenger.documentNumber);
  if (fullName) errors.fullName = fullName;
  if (documentNumber) errors.documentNumber = documentNumber;
  return errors;
}

export interface CheckoutTotals {
  seatCount: number;
  seatsSubtotal: number;
  bagCount: number;
  baggageSubtotal: number;
  total: number;
}

/** The same arithmetic the server applies in S2: each seat rounded to pesos, then added. */
export function checkoutTotals(
  seats: SeatDTO[],
  basePrice: number,
  passengers: ReadonlyMap<string, PassengerDraft>,
  extraBaggageFeeCop: number,
): CheckoutTotals {
  const seatsSubtotal = seats.reduce(
    (sum, seat) => sum + seatPrice(basePrice, seat.priceModifier),
    0,
  );
  const bagCount = seats.reduce(
    (sum, seat) => sum + (passengers.get(seat.id)?.extraBaggageCount ?? 0),
    0,
  );
  const baggageSubtotal = bagCount * extraBaggageFeeCop;
  return {
    seatCount: seats.length,
    seatsSubtotal,
    bagCount,
    baggageSubtotal,
    total: seatsSubtotal + baggageSubtotal,
  };
}

/** Every passenger, the contact email and the card pass the shared rules (Q7, Q8). */
export function isCheckoutComplete(
  seats: SeatDTO[],
  passengers: ReadonlyMap<string, PassengerDraft>,
  contactEmail: string,
  payment: PaymentInput,
  now: Date,
): boolean {
  const passengersValid = seats.every(
    (seat) => Object.keys(passengerErrors(passengers.get(seat.id) ?? EMPTY_PASSENGER)).length === 0,
  );
  return (
    passengersValid &&
    contactEmailError(contactEmail) === null &&
    Object.keys(paymentErrors(payment, now)).length === 0
  );
}
