import { formatCardNumber, formatExpiry } from './cardFormat';

describe('formatCardNumber', () => {
  it.each([
    ['4242424242424242', '4242 4242 4242 4242'],
    ['4242 4242-4242', '4242 4242 4242'],
    ['42a4', '424'],
    ['', ''],
    ['4242424242424242123', '4242 4242 4242 4242 123'],
    ['42424242424242421234', '4242 4242 4242 4242 123'],
    // AMEX groups 4-6-5 and stops at 15 digits.
    ['378282246310005', '3782 822463 10005'],
    ['3782822463100059', '3782 822463 10005'],
    ['37828', '3782 8'],
  ])('%j → %j', (raw, formatted) => {
    expect(formatCardNumber(raw)).toBe(formatted);
  });
});

describe('formatExpiry', () => {
  it.each([
    ['1', '1'],
    ['12', '12'],
    ['122', '12/2'],
    ['1230', '12/30'],
    ['12/30', '12/30'],
    ['12305', '12/30'],
    ['ab', ''],
  ])('%j → %j', (raw, formatted) => {
    expect(formatExpiry(raw)).toBe(formatted);
  });
});
