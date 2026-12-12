/** Las horas se muestran en hora de Colombia (A5); la búsqueda sigue en UTC (Q6). */
export const DISPLAY_TIME_ZONE = 'America/Bogota';

const priceFormatter = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const timeFormatter = new Intl.DateTimeFormat('es-CO', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: DISPLAY_TIME_ZONE,
});

/** `YYYY-MM-DD` de un instante en la zona de visualización. */
const localDayFormatter = new Intl.DateTimeFormat('en-CA', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: DISPLAY_TIME_ZONE,
});

/** Un día de calendario `YYYY-MM-DD` se interpreta en UTC para no desfasarlo. */
const dayLabelFormatter = new Intl.DateTimeFormat('es-CO', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

export function formatPrice(value: number): string {
  return priceFormatter.format(value);
}

export function formatTime(iso: string): string {
  return timeFormatter.format(new Date(iso));
}

export function formatDuration(departureIso: string, arrivalIso: string): string {
  const minutes = Math.round((Date.parse(arrivalIso) - Date.parse(departureIso)) / 60_000);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  if (rest === 0) return `${hours} h`;
  return `${hours} h ${String(rest).padStart(2, '0')} min`;
}

/** Días de diferencia entre la fecha local de llegada y la de salida (p. ej. +1). */
export function dayOffset(departureIso: string, arrivalIso: string): number {
  const day = (iso: string) => Date.parse(`${localDayFormatter.format(new Date(iso))}T00:00:00Z`);
  return Math.round((day(arrivalIso) - day(departureIso)) / 86_400_000);
}

export function formatSeats(count: number): string {
  if (count === 0) return 'Sin cupos disponibles';
  return count === 1 ? '1 cupo disponible' : `${count} cupos disponibles`;
}

export function formatDayLabel(day: string): string {
  return dayLabelFormatter.format(new Date(`${day}T00:00:00Z`));
}
