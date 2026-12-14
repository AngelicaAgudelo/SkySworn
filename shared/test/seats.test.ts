import { createHash } from 'node:crypto';
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  FLIGHT_AVAILABILITY_CHANGED,
  FLIGHT_JOIN,
  FLIGHT_LEAVE,
  flightRoom,
  FlightStatus,
  hashSessionId,
  SeatClass,
  SEAT_LOCKED,
  SEAT_RELEASED,
  SeatReleaseReason,
  SeatStatus,
  type FlightAvailabilityChangedPayload,
  type FlightRoomRequest,
  type FlightSeatMapDTO,
  type LockSeatRequest,
  type ReleaseSeatResponse,
  type SeatDTO,
  type SeatLockedPayload,
  type SeatReleasedPayload,
} from '../src';

describe('shared/types — seat enums (HU2 spec §2)', () => {
  it('SeatClass exposes exactly ECONOMY and BUSINESS', () => {
    expect(SeatClass).toEqual({ ECONOMY: 'ECONOMY', BUSINESS: 'BUSINESS' });
    expect(Object.isFrozen(SeatClass)).toBe(true);
    expectTypeOf<SeatClass>().toEqualTypeOf<'ECONOMY' | 'BUSINESS'>();
  });

  it('SeatStatus exposes the 3 effective statuses, LOCKED included', () => {
    expect(SeatStatus).toEqual({ AVAILABLE: 'AVAILABLE', LOCKED: 'LOCKED', BOOKED: 'BOOKED' });
    expect(Object.isFrozen(SeatStatus)).toBe(true);
    expectTypeOf<SeatStatus>().toEqualTypeOf<'AVAILABLE' | 'LOCKED' | 'BOOKED'>();
  });
});

describe('shared/types — seat map DTOs (HU2 spec §4)', () => {
  it('SeatDTO has exactly the 10 public fields', () => {
    expectTypeOf<SeatDTO>().toEqualTypeOf<{
      id: string;
      flightId: string;
      seatNumber: string;
      rowNumber: number;
      columnLetter: string;
      seatClass: SeatClass;
      priceModifier: number;
      status: SeatStatus;
      lockedBy: string | null;
      lockExpiresAt: string | null;
    }>();
  });

  it('FlightSeatMapDTO is the flight summary plus its ordered seats and the bag fee (HU3 Q4)', () => {
    expectTypeOf<FlightSeatMapDTO>().toEqualTypeOf<{
      flightId: string;
      flightNumber: string;
      origin: string;
      destination: string;
      departureTime: string;
      basePrice: number;
      status: FlightStatus;
      extraBaggageFeeCop: number;
      seats: SeatDTO[];
    }>();
  });
});

describe('hashSessionId (Q2)', () => {
  const sessionId = '0f8e3b1c-6a2d-4c55-9e7a-2b1f4d6c8a90';

  it('is the lowercase SHA-256 hex digest of the sessionId', async () => {
    const expected = createHash('sha256').update(sessionId, 'utf8').digest('hex');
    await expect(hashSessionId(sessionId)).resolves.toBe(expected);
  });

  it('never returns the sessionId itself and differs per session', async () => {
    const other = '7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f';
    const [a, b] = await Promise.all([hashSessionId(sessionId), hashSessionId(other)]);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toContain(sessionId);
    expect(a).not.toBe(b);
  });
});

describe('seat locking contracts (HU2 spec §4)', () => {
  it('LockSeatRequest carries the sessionId and an optional seat cap', () => {
    expectTypeOf<LockSeatRequest>().toEqualTypeOf<{ sessionId: string; maxSeats?: number }>();
  });

  it('seat.locked carries the hashed holder and the expiry, never the raw sessionId', () => {
    expect(SEAT_LOCKED).toBe('seat.locked');
    expectTypeOf<SeatLockedPayload>().toEqualTypeOf<{
      flightId: string;
      seatId: string;
      lockedBy: string;
      lockExpiresAt: string;
    }>();
  });
});

describe('seat release contracts (HU2 spec §4)', () => {
  it('ReleaseSeatResponse names the seat, now AVAILABLE', () => {
    expectTypeOf<ReleaseSeatResponse>().toEqualTypeOf<{
      flightId: string;
      seatId: string;
      status: 'AVAILABLE';
    }>();
  });

  it('SeatReleaseReason exposes exactly MANUAL and EXPIRED', () => {
    expect(SeatReleaseReason).toEqual({ MANUAL: 'MANUAL', EXPIRED: 'EXPIRED' });
    expect(Object.isFrozen(SeatReleaseReason)).toBe(true);
    expectTypeOf<SeatReleaseReason>().toEqualTypeOf<'MANUAL' | 'EXPIRED'>();
  });

  it('seat.released carries the seat and the reason', () => {
    expect(SEAT_RELEASED).toBe('seat.released');
    expectTypeOf<SeatReleasedPayload>().toEqualTypeOf<{
      flightId: string;
      seatId: string;
      reason: SeatReleaseReason;
    }>();
  });
});

describe('seat map realtime contracts (HU2 spec §4)', () => {
  it('client → server flight room events', () => {
    expect(FLIGHT_JOIN).toBe('flight.join');
    expect(FLIGHT_LEAVE).toBe('flight.leave');
    expectTypeOf<FlightRoomRequest>().toEqualTypeOf<{ flightId: string }>();
  });

  it('flightRoom names the per-flight room', () => {
    expect(flightRoom('3f1c2b9e-8f4a-4c7d-9b2e-1a2b3c4d5e6f')).toBe(
      'flight:3f1c2b9e-8f4a-4c7d-9b2e-1a2b3c4d5e6f',
    );
  });

  it('flight.availability_changed carries the flight and its available seats', () => {
    expect(FLIGHT_AVAILABILITY_CHANGED).toBe('flight.availability_changed');
    expectTypeOf<FlightAvailabilityChangedPayload>().toEqualTypeOf<{
      flightId: string;
      availableSeats: number;
    }>();
  });
});
