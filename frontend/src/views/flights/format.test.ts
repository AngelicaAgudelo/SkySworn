import {
  formatDuration,
  formatPrice,
  formatSeats,
  formatTime,
  formatDayLabel,
  dayOffset,
  formatDepartureDay,
  formatSurcharge,
} from './format';

const normalize = (s: string) => s.replace(/\s/g, ' ');

describe('flight card formatting', () => {
  it('formatPrice uses Colombian pesos without decimals (A4)', () => {
    expect(normalize(formatPrice(250000))).toBe('$ 250.000');
    expect(normalize(formatPrice(1234567))).toBe('$ 1.234.567');
  });

  it('formatTime shows Colombia time in 24 h (A5)', () => {
    expect(formatTime('2026-12-20T11:00:00Z')).toBe('06:00');
    expect(formatTime('2026-12-20T23:30:00Z')).toBe('18:30');
    expect(formatTime('2026-12-21T04:45:00Z')).toBe('23:45');
  });

  it('formatDuration uses hours and minutes', () => {
    expect(formatDuration('2026-12-20T06:00:00Z', '2026-12-20T06:55:00Z')).toBe('55 min');
    expect(formatDuration('2026-12-20T06:00:00Z', '2026-12-20T07:05:00Z')).toBe('1 h 05 min');
    expect(formatDuration('2026-12-20T06:00:00Z', '2026-12-20T08:00:00Z')).toBe('2 h');
  });

  it('dayOffset tells whether arrival falls on another local day', () => {
    expect(dayOffset('2026-12-20T23:30:00Z', '2026-12-21T01:00:00Z')).toBe(0);
    expect(dayOffset('2026-12-21T04:00:00Z', '2026-12-21T05:30:00Z')).toBe(1);
  });

  it('formatSeats handles singular and plural', () => {
    expect(formatSeats(1)).toBe('1 cupo disponible');
    expect(formatSeats(115)).toBe('115 cupos disponibles');
    expect(formatSeats(0)).toBe('Sin cupos disponibles');
  });

  it('formatDayLabel shows the searched date without a time zone shift', () => {
    expect(formatDayLabel('2026-12-20')).toMatch(/20.*dic/i);
  });
});

describe('seat map formatting', () => {
  it('formatDepartureDay uses the Colombia calendar day', () => {
    expect(formatDepartureDay('2026-12-16T00:45:00Z')).toBe('mar, 15 de dic');
    expect(formatDepartureDay('2026-12-16T15:30:00Z')).toBe('mié, 16 de dic');
  });

  it('formatSurcharge turns a price modifier into a percentage', () => {
    expect(formatSurcharge(1.8)).toBe('80 %');
    expect(formatSurcharge(1.25)).toBe('25 %');
  });
});
