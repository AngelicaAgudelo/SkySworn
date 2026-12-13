import type { ValidationOptions } from 'class-validator';
import {
  cardHolderError,
  cardNumberDigits,
  cardNumberError,
  cvvError,
  detectCardBrand,
  expiryError,
  type CardBrand,
  type PaymentInput,
} from '@skysworn/shared';
import { SatisfiesRule } from '../common/validation/validators';

/**
 * Q7 for the API: every rule comes from `shared/src/payment.ts` (D3 of S1), the same code the
 * checkout form runs, so both accept and reject the same cards with the same messages.
 */

export const IsCardHolder = (options?: ValidationOptions) =>
  SatisfiesRule(cardHolderError, options);

export const IsCardNumber = (options?: ValidationOptions) =>
  SatisfiesRule(cardNumberError, options);

/** Valid through the last day of its month in Bogotá, against the server clock. */
export const IsCardExpiry = (options?: ValidationOptions) =>
  SatisfiesRule((value) => expiryError(value, new Date()), options);

/** 4 digits on AMEX, 3 on the rest; a card number that is not text counts as no brand. */
export const IsCardCvv = (options?: ValidationOptions) =>
  SatisfiesRule<PaymentInput>((value, payment) => {
    const cardNumber = typeof payment.cardNumber === 'string' ? payment.cardNumber : '';
    return cvvError(value, cardNumber);
  }, options);

export interface CardSummary {
  cardBrand: CardBrand;
  cardLast4: string;
}

/** All that is ever kept of a card (spec §6): the number and the CVV are dropped right here. */
export function cardSummary(cardNumber: string): CardSummary {
  const digits = cardNumberDigits(cardNumber);
  return { cardBrand: detectCardBrand(digits), cardLast4: digits.slice(-4) };
}
