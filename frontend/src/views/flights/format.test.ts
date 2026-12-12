import {
  formatDuration,
  formatPrice,
  formatSeats,
  formatTime,
  formatDayLabel,
  dayOffset,
} from './format';

const normalize = (s: string) => s.replace(/\s/g, ' ');

describe('formato de tarjetas de vuelo', () => {
  it('formatPrice usa pesos colombianos sin decimales (A4)', () => {
    expect(normalize(formatPrice(250000))).toBe('$ 250.000');
    expect(normalize(formatPrice(1234567))).toBe('$ 1.234.567');
  });

  it('formatTime muestra la hora de Colombia en 24 h (A5)', () => {
    expect(formatTime('2026-12-20T11:00:00Z')).toBe('06:00');
    expect(formatTime('2026-12-20T23:30:00Z')).toBe('18:30');
    expect(formatTime('2026-12-21T04:45:00Z')).toBe('23:45');
  });

  it('formatDuration en horas y minutos', () => {
    expect(formatDuration('2026-12-20T06:00:00Z', '2026-12-20T06:55:00Z')).toBe('55 min');
    expect(formatDuration('2026-12-20T06:00:00Z', '2026-12-20T07:05:00Z')).toBe('1 h 05 min');
    expect(formatDuration('2026-12-20T06:00:00Z', '2026-12-20T08:00:00Z')).toBe('2 h');
  });

  it('dayOffset indica si la llegada cae otro día en hora local', () => {
    expect(dayOffset('2026-12-20T23:30:00Z', '2026-12-21T01:00:00Z')).toBe(0);
    expect(dayOffset('2026-12-21T04:00:00Z', '2026-12-21T05:30:00Z')).toBe(1);
  });

  it('formatSeats maneja singular y plural', () => {
    expect(formatSeats(1)).toBe('1 cupo disponible');
    expect(formatSeats(115)).toBe('115 cupos disponibles');
    expect(formatSeats(0)).toBe('Sin cupos disponibles');
  });

  it('formatDayLabel muestra la fecha buscada sin desfase de zona horaria', () => {
    expect(formatDayLabel('2026-12-20')).toMatch(/20.*dic/i);
  });
});
