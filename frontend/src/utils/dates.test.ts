import { isCalendarDate, todayUtc } from './dates';

describe('dates', () => {
  it('todayUtc usa la fecha UTC (Q6), no la local', () => {
    expect(todayUtc(new Date('2026-12-13T04:30:00Z'))).toBe('2026-12-13');
    expect(todayUtc(new Date('2026-12-12T23:59:59Z'))).toBe('2026-12-12');
  });

  it('isCalendarDate valida formato estricto y fecha real', () => {
    expect(isCalendarDate('2026-12-20')).toBe(true);
    expect(isCalendarDate('2028-02-29')).toBe(true);
    expect(isCalendarDate('2026-02-30')).toBe(false);
    expect(isCalendarDate('2026/12/20')).toBe(false);
    expect(isCalendarDate('')).toBe(false);
  });
});
