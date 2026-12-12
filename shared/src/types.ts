/**
 * Contratos tipados compartidos (spec §5). Los "enums" se modelan como objetos
 * congelados `as const` + tipo unión: funcionan con `@IsEnum` de class-validator
 * en el backend y no requieren emitir código especial en el frontend (Vite/esbuild).
 */

export const TripType = Object.freeze({
  ONE_WAY: 'ONE_WAY',
  ROUND_TRIP: 'ROUND_TRIP',
} as const);
export type TripType = (typeof TripType)[keyof typeof TripType];

export const FlightStatus = Object.freeze({
  SCHEDULED: 'SCHEDULED',
  DELAYED: 'DELAYED',
  CANCELLED: 'CANCELLED',
  SOLD_OUT: 'SOLD_OUT',
} as const);
export type FlightStatus = (typeof FlightStatus)[keyof typeof FlightStatus];

/** Vuelo expuesto por la API: solo atributos públicos + conteo agregado de cupos. */
export interface FlightDTO {
  id: string;
  flightNumber: string;
  /** Código IATA de 3 letras. */
  origin: string;
  /** Código IATA de 3 letras. */
  destination: string;
  /** ISO 8601 en UTC. */
  departureTime: string;
  /** ISO 8601 en UTC. */
  arrivalTime: string;
  /** Tarifa base en COP. */
  basePrice: number;
  status: FlightStatus;
  availableSeats: number;
}

/** Respuesta de `GET /api/flights`; `inbound` vacío en `ONE_WAY`. */
export interface FlightSearchResponseDTO {
  outbound: FlightDTO[];
  inbound: FlightDTO[];
}

/** Cuerpo de `PATCH /api/flights/:id/status`. */
export interface UpdateFlightStatusRequest {
  status: FlightStatus;
}

/** Parámetros de `GET /api/flights` (fechas `YYYY-MM-DD`, evaluadas en UTC). */
export interface FlightSearchQuery {
  tripType: TripType;
  origin: string;
  destination: string;
  departureDate: string;
  returnDate?: string;
}

export interface ApiFieldError {
  field: string;
  message: string;
}

/** Formato único de error de la API (supuesto A2). */
export interface ApiErrorResponse {
  statusCode: number;
  error: string;
  message: string;
  errors: ApiFieldError[];
}

export interface Airport {
  code: string;
  city: string;
}

/** Aeropuertos disponibles en la búsqueda (decisión Q8). */
export const AIRPORTS: readonly Airport[] = Object.freeze([
  { code: 'BOG', city: 'Bogotá' },
  { code: 'MDE', city: 'Medellín' },
  { code: 'CTG', city: 'Cartagena' },
  { code: 'CLO', city: 'Cali' },
]);

/** Respuesta de `GET /api/health`. */
export type DependencyState = 'up' | 'down';
export interface HealthResponse {
  status: 'ok' | 'error';
  postgres: DependencyState;
  redis: DependencyState;
}
