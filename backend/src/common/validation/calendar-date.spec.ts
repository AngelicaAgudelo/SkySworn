import { addDaysUtc, isCalendarDate, todayUtc, utcDayRange } from './calendar-date';

describe('calendar-date', () => {
  describe('isCalendarDate', () => {
    it.each(['2026-12-20', '2028-02-29', '2027-01-01', '2026-12-31'])('acepta %s', (value) => {
      expect(isCalendarDate(value)).toBe(true);
    });

    it.each([
      ['fecha inexistente', '2026-02-30'],
      ['febrero 29 en año no bisiesto', '2027-02-29'],
      ['mes 13', '2026-13-01'],
      ['día 00', '2026-12-00'],
      ['texto', 'mañana'],
      ['barras', '2026/12/20'],
      ['sin ceros', '2026-1-5'],
      ['con hora', '2026-12-20T00:00:00Z'],
      ['espacios', ' 2026-12-20'],
      ['vacío', ''],
      ['no string', 20261220],
      ['arreglo', ['2026-12-20']],
    ])('rechaza %s', (_label, value) => {
      expect(isCalendarDate(value)).toBe(false);
    });
  });

  it('todayUtc usa la fecha UTC, no la local', () => {
    // 23:30 del 12 en Bogotá = 04:30Z del 13.
    expect(todayUtc(new Date('2026-12-13T04:30:00Z'))).toBe('2026-12-13');
    expect(todayUtc(new Date('2026-12-12T23:59:59Z'))).toBe('2026-12-12');
  });

  it('addDaysUtc suma días cruzando meses y años', () => {
    expect(addDaysUtc('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysUtc('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('utcDayRange devuelve [día 00:00Z, día+1 00:00Z)', () => {
    const { from, to } = utcDayRange('2026-12-20');
    expect(from.toISOString()).toBe('2026-12-20T00:00:00.000Z');
    expect(to.toISOString()).toBe('2026-12-21T00:00:00.000Z');
  });
});
