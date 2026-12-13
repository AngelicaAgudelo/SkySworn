import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  AIRPORTS,
  FLIGHT_STATUS_CHANGED,
  FLIGHTS_FEED_ROOM,
  FLIGHTS_SUBSCRIBE,
  FLIGHTS_UNSUBSCRIBE,
  FlightStatus,
  TripType,
  type ApiErrorResponse,
  type FlightDTO,
  type FlightSearchResponseDTO,
  type FlightStatusChangedPayload,
  type UpdateFlightStatusRequest,
} from '../src';

describe('shared/types — frozen enums (spec §5)', () => {
  it('TripType exposes exactly ONE_WAY and ROUND_TRIP', () => {
    expect(TripType).toEqual({ ONE_WAY: 'ONE_WAY', ROUND_TRIP: 'ROUND_TRIP' });
    expect(Object.isFrozen(TripType)).toBe(true);
  });

  it('FlightStatus exposes exactly the 4 spec statuses', () => {
    expect(FlightStatus).toEqual({
      SCHEDULED: 'SCHEDULED',
      DELAYED: 'DELAYED',
      CANCELLED: 'CANCELLED',
      SOLD_OUT: 'SOLD_OUT',
    });
    expect(Object.isFrozen(FlightStatus)).toBe(true);
  });

  it('enum types are the union of their values', () => {
    expectTypeOf<TripType>().toEqualTypeOf<'ONE_WAY' | 'ROUND_TRIP'>();
    expectTypeOf<FlightStatus>().toEqualTypeOf<
      'SCHEDULED' | 'DELAYED' | 'CANCELLED' | 'SOLD_OUT'
    >();
  });
});

describe('shared/types — DTOs', () => {
  it('FlightDTO has exactly the 9 public fields', () => {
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

  it('FlightSearchResponseDTO groups outbound and inbound', () => {
    expectTypeOf<FlightSearchResponseDTO>().toEqualTypeOf<{
      outbound: FlightDTO[];
      inbound: FlightDTO[];
    }>();
  });

  it('UpdateFlightStatusRequest only accepts status', () => {
    expectTypeOf<UpdateFlightStatusRequest>().toEqualTypeOf<{ status: FlightStatus }>();
  });

  it('ApiErrorResponse follows the A2 format', () => {
    expectTypeOf<ApiErrorResponse>().toEqualTypeOf<{
      statusCode: number;
      error: string;
      message: string;
      errors: { field: string; message: string }[];
    }>();
  });
});

describe('shared/types — AIRPORTS', () => {
  it('includes the seed airports with a 3-letter IATA code and city', () => {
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
  it('frozen event and room names', () => {
    expect(FLIGHT_STATUS_CHANGED).toBe('flight.status_changed');
    expect(FLIGHTS_FEED_ROOM).toBe('flights:feed');
  });

  it('client → server room events (A8)', () => {
    expect(FLIGHTS_SUBSCRIBE).toBe('flights:subscribe');
    expect(FLIGHTS_UNSUBSCRIBE).toBe('flights:unsubscribe');
  });

  it('FlightStatusChangedPayload has flightId, status and updatedAt', () => {
    expectTypeOf<FlightStatusChangedPayload>().toEqualTypeOf<{
      flightId: string;
      status: FlightStatus;
      updatedAt: string;
    }>();
  });
});
