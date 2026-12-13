import { addDaysUtc, isCalendarDate, todayUtc, utcDayRange } from './calendar-date';

describe('calendar-date', () => {
  describe('isCalendarDate', () => {
    it.each(['2026-12-20', '2028-02-29', '2027-01-01', '2026-12-31'])('accepts %s', (value) => {
      expect(isCalendarDate(value)).toBe(true);
    });

    it.each([
      ['non-existent date', '2026-02-30'],
      ['February 29 in a non-leap year', '2027-02-29'],
      ['month 13', '2026-13-01'],
      ['day 00', '2026-12-00'],
      ['free text', 'mañana'],
      ['slashes', '2026/12/20'],
      ['missing zero padding', '2026-1-5'],
      ['with time', '2026-12-20T00:00:00Z'],
      ['surrounding spaces', ' 2026-12-20'],
      ['empty', ''],
      ['not a string', 20261220],
      ['array', ['2026-12-20']],
    ])('rejects %s', (_label, value) => {
      expect(isCalendarDate(value)).toBe(false);
    });
  });

  it('todayUtc uses the UTC date, not the local one', () => {
    // 23:30 on the 12th in Bogotá = 04:30Z on the 13th.
    expect(todayUtc(new Date('2026-12-13T04:30:00Z'))).toBe('2026-12-13');
    expect(todayUtc(new Date('2026-12-12T23:59:59Z'))).toBe('2026-12-12');
  });

  it('addDaysUtc adds days across months and years', () => {
    expect(addDaysUtc('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysUtc('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('utcDayRange returns [day 00:00Z, day+1 00:00Z)', () => {
    const { from, to } = utcDayRange('2026-12-20');
    expect(from.toISOString()).toBe('2026-12-20T00:00:00.000Z');
    expect(to.toISOString()).toBe('2026-12-21T00:00:00.000Z');
  });
});
