import {
  AIRPORTS,
  DEFAULT_PASSENGERS,
  MAX_PASSENGERS,
  MIN_PASSENGERS,
  TripType,
  type FlightSearchQuery,
} from '@skysworn/shared';
import { isCalendarDate } from '../../utils/dates';

export interface SearchFormValues {
  tripType: TripType;
  origin: string;
  destination: string;
  departureDate: string;
  /** Only meaningful in ROUND_TRIP; kept empty in ONE_WAY. */
  returnDate: string;
  passengers: number;
}

export const EMPTY_SEARCH_FORM: SearchFormValues = {
  tripType: TripType.ONE_WAY,
  origin: '',
  destination: '',
  departureDate: '',
  returnDate: '',
  passengers: DEFAULT_PASSENGERS,
};

export type SearchFormField = Exclude<keyof SearchFormValues, 'tripType' | 'passengers'>;
export type SearchFormErrors = Partial<Record<SearchFormField, string>>;

const AIRPORT_CODES = new Set(AIRPORTS.map((a) => a.code));

function airportError(code: string, missing: string): string | undefined {
  if (!code) return missing;
  if (!AIRPORT_CODES.has(code)) return 'Aeropuerto no disponible';
  return undefined;
}

/** Mirrors the server rules; the server always revalidates. */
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

  if (values.tripType === TripType.ROUND_TRIP) {
    if (!values.returnDate) errors.returnDate = 'Selecciona la fecha de regreso';
    else if (!isCalendarDate(values.returnDate)) errors.returnDate = 'Fecha inválida';
    else if (isCalendarDate(values.departureDate) && values.returnDate < values.departureDate) {
      errors.returnDate = 'El regreso no puede ser antes de la ida';
    }
  }

  return errors;
}

export function isSearchFormValid(values: SearchFormValues, today: string): boolean {
  return Object.keys(validateSearchForm(values, today)).length === 0;
}

export function withTripType(values: SearchFormValues, tripType: TripType): SearchFormValues {
  return {
    ...values,
    tripType,
    returnDate: tripType === TripType.ONE_WAY ? '' : values.returnDate,
  };
}

export function swapRoute(values: SearchFormValues): SearchFormValues {
  return { ...values, origin: values.destination, destination: values.origin };
}

export function withPassengers(values: SearchFormValues, passengers: number): SearchFormValues {
  return {
    ...values,
    passengers: Math.min(MAX_PASSENGERS, Math.max(MIN_PASSENGERS, passengers)),
  };
}

export function toSearchQuery(values: SearchFormValues): FlightSearchQuery {
  const { returnDate, ...query } = values;
  return query.tripType === TripType.ROUND_TRIP ? { ...query, returnDate } : query;
}
