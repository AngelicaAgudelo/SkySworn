import { describe, expect, it } from 'vitest';
import {
  CardBrand,
  cardHolderError,
  cardNumberDigits,
  cardNumberError,
  cvvError,
  cvvLength,
  detectCardBrand,
  expiryError,
  isLuhnValid,
  paymentErrors,
} from '../src';

// Bogotá is UTC-5 all year: 2026-12-01T05:00Z is midnight of December 1st there.
const LAST_SECOND_OF_NOVEMBER = new Date('2026-12-01T04:59:59Z');
const FIRST_SECOND_OF_DECEMBER = new Date('2026-12-01T05:00:00Z');

describe('shared/payment — Luhn (Q7)', () => {
  it.each([
    '4242424242424242',
    '4111111111111111',
    '5555555555554444',
    '2223003122003222',
    '378282246310005',
    '6011111111111117',
  ])('accepts %s', (digits) => {
    expect(isLuhnValid(digits)).toBe(true);
  });

  it.each(['4242424242424241', '1234567812345678', '0000000000000001', '', 'abcd'])(
    'rejects %j',
    (digits) => {
      expect(isLuhnValid(digits)).toBe(false);
    },
  );
});

describe('shared/payment — brand by prefix (Q7)', () => {
  it.each([
    ['4242424242424242', CardBrand.VISA],
    ['4', CardBrand.VISA],
    ['5100000000000000', CardBrand.MASTERCARD],
    ['5500000000000000', CardBrand.MASTERCARD],
    ['2221000000000000', CardBrand.MASTERCARD],
    ['2720999999999999', CardBrand.MASTERCARD],
    ['340000000000000', CardBrand.AMEX],
    ['370000000000000', CardBrand.AMEX],
    ['5000000000000000', CardBrand.OTHER],
    ['5600000000000000', CardBrand.OTHER],
    ['2220999999999999', CardBrand.OTHER],
    ['2721000000000000', CardBrand.OTHER],
    ['350000000000000', CardBrand.OTHER],
    ['6011111111111117', CardBrand.OTHER],
    ['', CardBrand.OTHER],
  ])('%j is %s', (digits, brand) => {
    expect(detectCardBrand(digits)).toBe(brand);
  });

  it('the CVV has 4 digits on AMEX and 3 on every other brand', () => {
    expect(cvvLength(CardBrand.AMEX)).toBe(4);
    expect(cvvLength(CardBrand.VISA)).toBe(3);
    expect(cvvLength(CardBrand.MASTERCARD)).toBe(3);
    expect(cvvLength(CardBrand.OTHER)).toBe(3);
  });
});

describe('shared/payment — field rules (Q7)', () => {
  it('reads the digits of a grouped card number', () => {
    expect(cardNumberDigits(' 4242 4242-4242 4242 ')).toBe('4242424242424242');
  });

  it.each([
    ['4242 4242 4242 4242', null],
    ['3782 822463 10005', null],
    ['', 'Ingresa el número de la tarjeta'],
    ['4242 4242 4242 4241', 'Número de tarjeta inválido'],
    ['4242 42', 'Número de tarjeta inválido'],
    ['4242 4242 4242 424a', 'Número de tarjeta inválido'],
    ['42424242424242424242', 'Número de tarjeta inválido'],
  ])('card number %j → %j', (raw, error) => {
    expect(cardNumberError(raw)).toBe(error);
  });

  it.each([
    ['11/26', LAST_SECOND_OF_NOVEMBER, null],
    ['11/26', FIRST_SECOND_OF_DECEMBER, 'La tarjeta está vencida'],
    ['12/26', FIRST_SECOND_OF_DECEMBER, null],
    ['01/27', FIRST_SECOND_OF_DECEMBER, null],
    ['12/25', FIRST_SECOND_OF_DECEMBER, 'La tarjeta está vencida'],
    ['', FIRST_SECOND_OF_DECEMBER, 'Ingresa el vencimiento'],
    ['13/26', FIRST_SECOND_OF_DECEMBER, 'Usa el formato MM/AA'],
    ['00/27', FIRST_SECOND_OF_DECEMBER, 'Usa el formato MM/AA'],
    ['1/27', FIRST_SECOND_OF_DECEMBER, 'Usa el formato MM/AA'],
    ['12/2027', FIRST_SECOND_OF_DECEMBER, 'Usa el formato MM/AA'],
  ])('expiry %j at %s → %j', (expiry, now, error) => {
    expect(expiryError(expiry, now)).toBe(error);
  });

  it.each([
    ['123', '4242 4242 4242 4242', null],
    ['1234', '3782 822463 10005', null],
    ['1234', '4242 4242 4242 4242', 'El CVV tiene 3 dígitos'],
    ['123', '3782 822463 10005', 'El CVV tiene 4 dígitos'],
    ['12a', '4242 4242 4242 4242', 'El CVV tiene 3 dígitos'],
    ['', '4242 4242 4242 4242', 'Ingresa el CVV'],
  ])('CVV %j for %j → %j', (cvv, cardNumber, error) => {
    expect(cvvError(cvv, cardNumber)).toBe(error);
  });

  it.each([
    ['Jo', null],
    ['  Jo  ', null],
    ["María José Pérez-O'Neil", null],
    ['J', 'Usa de 2 a 60 letras, como aparece en la tarjeta'],
    ['J'.repeat(61), 'Usa de 2 a 60 letras, como aparece en la tarjeta'],
    ['Ana 2', 'Usa de 2 a 60 letras, como aparece en la tarjeta'],
    ['   ', 'Ingresa el nombre del titular'],
  ])('card holder %j → %j', (raw, error) => {
    expect(cardHolderError(raw)).toBe(error);
  });

  it('collects the error of every payment field, and none for a valid card', () => {
    const valid = {
      cardHolder: 'Ana Pérez',
      cardNumber: '4242 4242 4242 4242',
      expiry: '12/26',
      cvv: '123',
    };
    expect(paymentErrors(valid, FIRST_SECOND_OF_DECEMBER)).toEqual({});
    expect(
      paymentErrors(
        { cardHolder: '', cardNumber: '4242', expiry: '11/26', cvv: '12' },
        FIRST_SECOND_OF_DECEMBER,
      ),
    ).toEqual({
      cardHolder: 'Ingresa el nombre del titular',
      cardNumber: 'Número de tarjeta inválido',
      expiry: 'La tarjeta está vencida',
      cvv: 'El CVV tiene 3 dígitos',
    });
  });
});
