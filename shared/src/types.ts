/**
 * "Enums" are frozen `as const` objects plus a union type: they work with class-validator
 * `@IsEnum` and need no special code generation in the frontend (Vite/esbuild).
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

export interface FlightDTO {
  id: string;
  flightNumber: string;
  /** 3-letter IATA code. */
  origin: string;
  /** 3-letter IATA code. */
  destination: string;
  /** ISO 8601, UTC. */
  departureTime: string;
  /** ISO 8601, UTC. */
  arrivalTime: string;
  /** Base fare in COP. */
  basePrice: number;
  status: FlightStatus;
  availableSeats: number;
}

/** `inbound` is empty for `ONE_WAY`. */
export interface FlightSearchResponseDTO {
  outbound: FlightDTO[];
  inbound: FlightDTO[];
}

export interface UpdateFlightStatusRequest {
  status: FlightStatus;
}

/** Dates are `YYYY-MM-DD`, evaluated in UTC. */
export interface FlightSearchQuery {
  tripType: TripType;
  origin: string;
  destination: string;
  departureDate: string;
  returnDate?: string;
  /** 1 to 6; the API uses 1 when absent and drops flights with fewer available seats (Q16). */
  passengers?: number;
}

export interface ApiFieldError {
  field: string;
  message: string;
}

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

export const AIRPORTS: readonly Airport[] = Object.freeze([
  { code: 'BOG', city: 'Bogotá' },
  { code: 'MDE', city: 'Medellín' },
  { code: 'CTG', city: 'Cartagena' },
  { code: 'CLO', city: 'Cali' },
]);

export type DependencyState = 'up' | 'down';
export interface HealthResponse {
  status: 'ok' | 'error';
  postgres: DependencyState;
  redis: DependencyState;
}

export const SeatClass = Object.freeze({
  ECONOMY: 'ECONOMY',
  BUSINESS: 'BUSINESS',
} as const);
export type SeatClass = (typeof SeatClass)[keyof typeof SeatClass];

/** Effective status: PostgreSQL stores only AVAILABLE and BOOKED; LOCKED comes from Redis. */
export const SeatStatus = Object.freeze({
  AVAILABLE: 'AVAILABLE',
  LOCKED: 'LOCKED',
  BOOKED: 'BOOKED',
} as const);
export type SeatStatus = (typeof SeatStatus)[keyof typeof SeatStatus];

export interface SeatDTO {
  id: string;
  flightId: string;
  /** e.g. `3A`. */
  seatNumber: string;
  rowNumber: number;
  columnLetter: string;
  seatClass: SeatClass;
  /** Multiplies the flight base fare. */
  priceModifier: number;
  status: SeatStatus;
  /** `hashSessionId` of the holder, never the raw sessionId (Q2); `null` unless LOCKED. */
  lockedBy: string | null;
  /** ISO 8601; `null` unless LOCKED. */
  lockExpiresAt: string | null;
}

/** Seats ordered by `rowNumber`, then `columnLetter`. */
export interface FlightSeatMapDTO {
  flightId: string;
  flightNumber: string;
  origin: string;
  destination: string;
  /** ISO 8601, UTC. */
  departureTime: string;
  /** Base fare in COP. */
  basePrice: number;
  status: FlightStatus;
  /** Price of one extra checked bag in COP (`EXTRA_BAGGAGE_FEE_COP`, HU3 Q4). */
  extraBaggageFeeCop: number;
  seats: SeatDTO[];
}

/** Body of `POST /api/flights/:flightId/seats/:seatId/lock`. */
export interface LockSeatRequest {
  /** UUID v4 of the browser tab; never published (Q2). */
  sessionId: string;
  /** 1 to 6; the server caps it at 6 seats per session and flight either way. */
  maxSeats?: number;
}

/** Response of `DELETE /api/flights/:flightId/seats/:seatId/lock`. */
export interface ReleaseSeatResponse {
  flightId: string;
  seatId: string;
  status: typeof SeatStatus.AVAILABLE;
}

export const CardBrand = Object.freeze({
  VISA: 'VISA',
  MASTERCARD: 'MASTERCARD',
  AMEX: 'AMEX',
  OTHER: 'OTHER',
} as const);
export type CardBrand = (typeof CardBrand)[keyof typeof CardBrand];

export const BookingStatus = Object.freeze({
  CONFIRMED: 'CONFIRMED',
} as const);
export type BookingStatus = (typeof BookingStatus)[keyof typeof BookingStatus];

/** Extra checked bags (23 kg) per passenger. */
export const MAX_EXTRA_BAGGAGE = 2;

/** A–Z and 2–9 without the ambiguous 0, O, 1 and I. */
export const PNR_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const PNR_LENGTH = 6;

export interface BookingPassengerInput {
  seatId: string;
  fullName: string;
  documentNumber: string;
  /** 0 to MAX_EXTRA_BAGGAGE. */
  extraBaggageCount: number;
}

/** Simulated card: the server keeps only `cardBrand` and `cardLast4`. */
export interface PaymentInput {
  cardHolder: string;
  cardNumber: string;
  /** `MM/YY`. */
  expiry: string;
  cvv: string;
}

/**
 * Body of `POST /api/bookings` (headers `x-session-id` and `idempotency-key`).
 * Carries no totals: the server prices every booking.
 */
export interface CreateBookingRequest {
  flightId: string;
  contactEmail: string;
  /** 1 to 6, one per seat, without repeated `seatId`. */
  passengers: BookingPassengerInput[];
  payment: PaymentInput;
}

export interface BookingFlightSummaryDTO {
  flightId: string;
  flightNumber: string;
  origin: string;
  destination: string;
  /** ISO 8601, UTC. */
  departureTime: string;
  /** ISO 8601, UTC. */
  arrivalTime: string;
}

/** One passenger and seat; the document number is never returned. */
export interface BookingItemDTO {
  seatId: string;
  /** e.g. `3A`. */
  seatNumber: string;
  seatClass: SeatClass;
  passengerFullName: string;
  /** `seatPrice` at booking time. */
  seatPriceCop: number;
  extraBaggageCount: number;
  /** `extraBaggageCount` × the bag fee at booking time. */
  baggageFeeCop: number;
}

/** Response of `POST /api/bookings` (201, or 200 on an idempotent retry) and `GET /api/bookings/:pnrCode`. */
export interface BookingConfirmationDTO {
  id: string;
  pnrCode: string;
  status: BookingStatus;
  flight: BookingFlightSummaryDTO;
  items: BookingItemDTO[];
  seatsSubtotalCop: number;
  baggageTotalCop: number;
  totalAmountCop: number;
  cardBrand: CardBrand;
  cardLast4: string;
  /** ISO 8601. */
  createdAt: string;
}

/** Seat counts of one cabin or the whole flight: `available + locked + booked === total`. */
export interface CabinMetricsDTO {
  total: number;
  available: number;
  locked: number;
  booked: number;
}

/** Rates are percentages with one decimal, `0` when `total === 0` (HU4 spec §3). */
export interface OccupancySummaryDTO extends CabinMetricsDTO {
  /** `booked / total`. */
  occupancyRate: number;
  /** `(booked + locked) / total`. */
  activeDemandRate: number;
}

export type OccupancyFlightDTO = Pick<
  FlightDTO,
  'id' | 'flightNumber' | 'origin' | 'destination' | 'departureTime' | 'arrivalTime' | 'status'
>;

/** One seat of the dashboard: no lock holder (Q2). */
export interface DashboardSeatStateDTO {
  id: string;
  /** e.g. `3A`. */
  seatNumber: string;
  seatClass: SeatClass;
  status: SeatStatus;
  /** ISO 8601; `null` unless LOCKED (Q4). */
  lockExpiresAt: string | null;
}

/** Response of `GET /api/flights/:flightId/metrics`; seats ordered by row, then column. */
export interface FlightOccupancyMetricsDTO {
  flight: OccupancyFlightDTO;
  summary: OccupancySummaryDTO;
  byCabin: Record<SeatClass, CabinMetricsDTO>;
  seats: DashboardSeatStateDTO[];
  /** ISO 8601, when the server answered: calibrates the client clock (Q4). */
  serverTime: string;
}
