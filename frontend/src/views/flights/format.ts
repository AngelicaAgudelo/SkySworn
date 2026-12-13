/** Times are shown in Colombia time (A5); searching stays in UTC (Q6). */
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

const localDayFormatter = new Intl.DateTimeFormat('en-CA', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: DISPLAY_TIME_ZONE,
});

/** Parsed as UTC so the calendar day never shifts. */
const dayLabelFormatter = new Intl.DateTimeFormat('es-CO', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

const departureDayFormatter = new Intl.DateTimeFormat('es-CO', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: DISPLAY_TIME_ZONE,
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

/** The local (Colombia) calendar day of a departure. */
export function formatDepartureDay(iso: string): string {
  return departureDayFormatter.format(new Date(iso));
}

/** `1.8` → `80 %`. */
export function formatSurcharge(priceModifier: number): string {
  return `${Math.round((priceModifier - 1) * 100)} %`;
}
