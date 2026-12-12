import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  AIRPORTS,
  FLIGHT_STATUS_CHANGED,
  FLIGHTS_FEED_ROOM,
  FlightStatus,
  TripType,
  type ApiErrorResponse,
  type FlightDTO,
  type FlightSearchResponseDTO,
  type FlightStatusChangedPayload,
  type UpdateFlightStatusRequest,
} from '../src';

describe('shared/types — enums congelados (spec §5)', () => {
  it('TripType expone exactamente ONE_WAY y ROUND_TRIP', () => {
    expect(TripType).toEqual({ ONE_WAY: 'ONE_WAY', ROUND_TRIP: 'ROUND_TRIP' });
    expect(Object.isFrozen(TripType)).toBe(true);
  });

  it('FlightStatus expone exactamente los 4 estados del spec', () => {
    expect(FlightStatus).toEqual({
      SCHEDULED: 'SCHEDULED',
      DELAYED: 'DELAYED',
      CANCELLED: 'CANCELLED',
      SOLD_OUT: 'SOLD_OUT',
    });
    expect(Object.isFrozen(FlightStatus)).toBe(true);
  });

  it('los tipos de los enums son la unión de sus valores', () => {
    expectTypeOf<TripType>().toEqualTypeOf<'ONE_WAY' | 'ROUND_TRIP'>();
    expectTypeOf<FlightStatus>().toEqualTypeOf<
      'SCHEDULED' | 'DELAYED' | 'CANCELLED' | 'SOLD_OUT'
    >();
  });
});

describe('shared/types — DTOs', () => {
  it('FlightDTO tiene exactamente los 9 campos públicos', () => {
    expectTypeOf<FlightDTO>().toEqualTypeOf<{
      id: string;
      flightNumber: string;
      origin: string;
      destination: string;
      departureTime: string;
      arrivalTime: string;
      basePrice: number;
      status: FlightStatus;
      availableSeats: number;
    }>();
  });

  it('FlightSearchResponseDTO agrupa outbound e inbound', () => {
    expectTypeOf<FlightSearchResponseDTO>().toEqualTypeOf<{
      outbound: FlightDTO[];
      inbound: FlightDTO[];
    }>();
  });

  it('UpdateFlightStatusRequest solo admite status', () => {
    expectTypeOf<UpdateFlightStatusRequest>().toEqualTypeOf<{ status: FlightStatus }>();
  });

  it('ApiErrorResponse sigue el formato A2', () => {
    expectTypeOf<ApiErrorResponse>().toEqualTypeOf<{
      statusCode: number;
      error: string;
      message: string;
      errors: { field: string; message: string }[];
    }>();
  });
});

describe('shared/types — AIRPORTS', () => {
  it('incluye las rutas del seed con código IATA de 3 letras y ciudad', () => {
    const codes = AIRPORTS.map((a) => a.code);
    expect(codes).toEqual(expect.arrayContaining(['BOG', 'MDE', 'CTG', 'CLO']));
    for (const airport of AIRPORTS) {
      expect(airport.code).toMatch(/^[A-Z]{3}$/);
      expect(airport.city.length).toBeGreaterThan(0);
    }
    expect(new Set(codes).size).toBe(codes.length);
  });
});

describe('shared/events', () => {
  it('nombre del evento y sala congelados', () => {
    expect(FLIGHT_STATUS_CHANGED).toBe('flight.status_changed');
    expect(FLIGHTS_FEED_ROOM).toBe('flights:feed');
  });

  it('FlightStatusChangedPayload tiene flightId, status y updatedAt', () => {
    expectTypeOf<FlightStatusChangedPayload>().toEqualTypeOf<{
      flightId: string;
      status: FlightStatus;
      updatedAt: string;
    }>();
  });
});
