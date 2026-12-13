import { CardBrand } from '@skysworn/shared';
import { cardSummary } from './payment.validator';

describe('cardSummary', () => {
  it.each([
    ['4242424242424242', CardBrand.VISA, '4242'],
    ['4242 4242 4242 4242', CardBrand.VISA, '4242'],
    ['5555555555554444', CardBrand.MASTERCARD, '4444'],
    ['2223003122003222', CardBrand.MASTERCARD, '3222'],
    ['3782 822463 10005', CardBrand.AMEX, '0005'],
    ['6011111111111117', CardBrand.OTHER, '1117'],
  ])('%j → %s ending in %s', (cardNumber, cardBrand, cardLast4) => {
    expect(cardSummary(cardNumber)).toEqual({ cardBrand, cardLast4 });
  });

  it('keeps nothing but the brand and the last 4 digits', () => {
    const summary = cardSummary('4242424242424242');
    expect(Object.keys(summary).sort()).toEqual(['cardBrand', 'cardLast4']);
    expect(JSON.stringify(summary)).not.toContain('424242424242');
  });
});
