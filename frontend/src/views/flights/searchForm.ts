import { AIRPORTS, TripType, type FlightSearchQuery } from '@skysworn/shared';
import { isCalendarDate } from '../../utils/dates';

/** Valores del formulario de búsqueda (S1: solo ida). */
export interface SearchFormValues {
  origin: string;
  destination: string;
  departureDate: string;
}

export type SearchFormField = keyof SearchFormValues;
export type SearchFormErrors = Partial<Record<SearchFormField, string>>;

const AIRPORT_CODES = new Set(AIRPORTS.map((a) => a.code));

function airportError(code: string, missing: string): string | undefined {
  if (!code) return missing;
  if (!AIRPORT_CODES.has(code)) return 'Aeropuerto no disponible';
  return undefined;
}

/**
 * Validación del cliente (misma regla que el servidor, que siempre revalida):
 * campos obligatorios, origen ≠ destino y fecha real no anterior a hoy UTC.
 */
export function validateSearchForm(values: SearchFormValues, today: string): SearchFormErrors {
  const errors: SearchFormErrors = {};

  const origin = airportError(values.origin, 'Selecciona el origen');
  if (origin) errors.origin = origin;

  const destination = airportError(values.destination, 'Selecciona el destino');
  if (destination) errors.destination = destination;
  else if (values.destination === values.origin) {
    errors.destination = 'El destino debe ser distinto del origen';
  }

  if (!values.departureDate) errors.departureDate = 'Selecciona la fecha de ida';
  else if (!isCalendarDate(values.departureDate)) errors.departureDate = 'Fecha inválida';
  else if (values.departureDate < today) {
    errors.departureDate = 'La fecha no puede ser anterior a hoy';
  }

  return errors;
}

export function isSearchFormValid(values: SearchFormValues, today: string): boolean {
  return Object.keys(validateSearchForm(values, today)).length === 0;
}

export function toSearchQuery(values: SearchFormValues): FlightSearchQuery {
  return { tripType: TripType.ONE_WAY, ...values };
}
