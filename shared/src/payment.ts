import { isPersonName, normalizeFullName } from './booking-input';
import { CardBrand, type PaymentInput } from './types';

/**
 * Simulated card rules of HU3 (Q7), shared by the checkout form and the bookings API. Each
 * `*Error` returns the message to show, or `null` when the value is valid.
 */

export const CARD_HOLDER_MIN_LENGTH = 2;
export const CARD_HOLDER_MAX_LENGTH = 60;
const CARD_NUMBER = /^[0-9]{12,19}$/;
const EXPIRY = /^(0[1-9]|1[0-2])\/([0-9]{2})$/;
/** Bogotá has no daylight saving time: always UTC-5. */
const BOGOTA_OFFSET_MS = -5 * 60 * 60 * 1000;

/** The digits of a number typed with spaces or hyphens between groups. */
export function cardNumberDigits(raw: string): string {
  return raw.replace(/[\s-]/g, '');
}

export function isLuhnValid(digits: string): boolean {
  if (!/^[0-9]+$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    let digit = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum > 0 && sum % 10 === 0;
}

/** 4 → VISA; 51–55 and 2221–2720 → MASTERCARD; 34 and 37 → AMEX; anything else → OTHER. */
export function detectCardBrand(digits: string): CardBrand {
  if (digits.startsWith('4')) return CardBrand.VISA;
  if (/^3[47]/.test(digits)) return CardBrand.AMEX;
  if (/^5[1-5]/.test(digits)) return CardBrand.MASTERCARD;
  const prefix = Number(digits.slice(0, 4));
  if (digits.length >= 4 && prefix >= 2221 && prefix <= 2720) return CardBrand.MASTERCARD;
  return CardBrand.OTHER;
}

export function cvvLength(brand: CardBrand): 3 | 4 {
  return brand === CardBrand.AMEX ? 4 : 3;
}

export function cardHolderError(raw: string): string | null {
  if (normalizeFullName(raw) === '') return 'Ingresa el nombre del titular';
  if (!isPersonName(raw, CARD_HOLDER_MIN_LENGTH, CARD_HOLDER_MAX_LENGTH)) {
    return 'Usa de 2 a 60 letras, como aparece en la tarjeta';
  }
  return null;
}

export function cardNumberError(raw: string): string | null {
  const digits = cardNumberDigits(raw);
  if (digits === '') return 'Ingresa el número de la tarjeta';
  if (!CARD_NUMBER.test(digits) || !isLuhnValid(digits)) return 'Número de tarjeta inválido';
  return null;
}

/** `MM/YY` is valid through the last day of that month, in Bogotá time. */
export function expiryError(raw: string, now: Date): string | null {
  if (raw === '') return 'Ingresa el vencimiento';
  const match = EXPIRY.exec(raw);
  if (!match) return 'Usa el formato MM/AA';
  const expiryMonths = (2000 + Number(match[2])) * 12 + Number(match[1]) - 1;
  const bogota = new Date(now.getTime() + BOGOTA_OFFSET_MS);
  const currentMonths = bogota.getUTCFullYear() * 12 + bogota.getUTCMonth();
  return expiryMonths < currentMonths ? 'La tarjeta está vencida' : null;
}

/** The length depends on the brand of `cardNumber`: 4 digits on AMEX, 3 on the rest. */
export function cvvError(raw: string, cardNumber: string): string | null {
  if (raw === '') return 'Ingresa el CVV';
  const length = cvvLength(detectCardBrand(cardNumberDigits(cardNumber)));
  return new RegExp(`^[0-9]{${length}}$`).test(raw) ? null : `El CVV tiene ${length} dígitos`;
}

export type PaymentErrors = Partial<Record<keyof PaymentInput, string>>;

/** Only the fields with an error appear. */
export function paymentErrors(payment: PaymentInput, now: Date): PaymentErrors {
  const errors: [keyof PaymentInput, string | null][] = [
    ['cardHolder', cardHolderError(payment.cardHolder)],
    ['cardNumber', cardNumberError(payment.cardNumber)],
    ['expiry', expiryError(payment.expiry, now)],
    ['cvv', cvvError(payment.cvv, payment.cardNumber)],
  ];
  return Object.fromEntries(errors.filter(([, message]) => message !== null));
}
