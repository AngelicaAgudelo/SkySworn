import { CardBrand, detectCardBrand } from '@skysworn/shared';

const AMEX_GROUPS = [4, 6, 5];
const AMEX_LENGTH = 15;
const MAX_CARD_LENGTH = 19;

/** Digits only, grouped 4-4-4-4 (4-6-5 on AMEX) and capped at the brand's length. */
export function formatCardNumber(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (detectCardBrand(digits) !== CardBrand.AMEX) {
    return (digits.slice(0, MAX_CARD_LENGTH).match(/.{1,4}/g) ?? []).join(' ');
  }
  const groups: string[] = [];
  let start = 0;
  for (const size of AMEX_GROUPS) {
    const group = digits.slice(start, Math.min(start + size, AMEX_LENGTH));
    if (group) groups.push(group);
    start += size;
  }
  return groups.join(' ');
}

/** `MM/YY`: the slash appears once the year starts. */
export function formatExpiry(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 4);
  return digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits;
}
