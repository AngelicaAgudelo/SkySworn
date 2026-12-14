import { availableRate, formatPercent } from './format';

const THIN_SPACE = '\u202F';

describe('formatPercent', () => {
  it.each([
    [66.7, '66,7'],
    [33.3, '33,3'],
    [0, '0,0'],
    [100, '100,0'],
    [5, '5,0'],
  ])('%d → "%s %%" with a fixed decimal and a thin space', (value, digits) => {
    expect(formatPercent(value)).toBe(`${digits}${THIN_SPACE}%`);
  });
});

describe('availableRate', () => {
  it('is the complement of the active demand, so both add up to 100', () => {
    expect(availableRate({ total: 120, activeDemandRate: 21.7 })).toBe(78.3);
    expect(availableRate({ total: 3, activeDemandRate: 66.7 })).toBe(33.3);
  });

  it('is 100 when nothing is locked or booked and 0 when everything is', () => {
    expect(availableRate({ total: 120, activeDemandRate: 0 })).toBe(100);
    expect(availableRate({ total: 120, activeDemandRate: 100 })).toBe(0);
  });

  it('is 0 for a flight without seats, like the other rates', () => {
    expect(availableRate({ total: 0, activeDemandRate: 0 })).toBe(0);
  });
});
