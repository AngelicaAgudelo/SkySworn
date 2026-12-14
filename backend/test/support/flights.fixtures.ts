import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type Redis from 'ioredis';
import { FlightStatus, SeatClass, SeatStatus } from '@skysworn/shared';
import { REDIS_CLIENT } from '../../src/common/redis/redis.constants';
import { Flight } from '../../src/flights/flight.entity';
import { lockKey } from '../../src/seats/seat-lock.keys';
import { Seat } from '../../src/seats/seat.entity';

export interface FlightFixture {
  flightNumber: string;
  origin: string;
  destination: string;
  departureTime: string;
  durationMinutes?: number;
  basePrice?: number;
  status?: FlightStatus;
  seats?: number;
  bookedSeats?: number;
  /** The first `businessRows` rows are BUSINESS; the rest, ECONOMY. */
  businessRows?: number;
}

const COLUMNS = ['A', 'B', 'C', 'D', 'E', 'F'];

/** The first `bookedSeats` seats are created as BOOKED. */
export async function insertFlight(
  dataSource: DataSource,
  fixture: FlightFixture,
): Promise<Flight> {
  const departure = new Date(fixture.departureTime);
  const flight = await dataSource.getRepository(Flight).save({
    flightNumber: fixture.flightNumber,
    origin: fixture.origin,
    destination: fixture.destination,
    departureTime: departure,
    arrivalTime: new Date(departure.getTime() + (fixture.durationMinutes ?? 60) * 60_000),
    basePrice: fixture.basePrice ?? 200_000,
    status: fixture.status ?? FlightStatus.SCHEDULED,
  });

  const total = fixture.seats ?? 120;
  const booked = fixture.bookedSeats ?? 0;
  const seats = Array.from({ length: total }, (_, i) => {
    const rowNumber = Math.floor(i / COLUMNS.length) + 1;
    const columnLetter = COLUMNS[i % COLUMNS.length];
    return {
      flightId: flight.id,
      seatNumber: `${rowNumber}${columnLetter}`,
      rowNumber,
      columnLetter,
      seatClass: rowNumber <= (fixture.businessRows ?? 0) ? SeatClass.BUSINESS : SeatClass.ECONOMY,
      priceModifier: 1,
      status: i < booked ? SeatStatus.BOOKED : SeatStatus.AVAILABLE,
    };
  });
  if (seats.length > 0) {
    await dataSource.createQueryBuilder().insert().into(Seat).values(seats).execute();
  }
  return flight;
}

/** Bookings go first: a flight with bookings cannot be deleted (D3); their items cascade. */
export async function deleteFlightsOnRoutes(dataSource: DataSource, airports: string[]) {
  await dataSource.query(
    `DELETE FROM bookings WHERE flight_id IN (
       SELECT id FROM flights WHERE origin = ANY($1) OR destination = ANY($1))`,
    [airports],
  );
  await dataSource
    .createQueryBuilder()
    .delete()
    .from(Flight)
    .where('origin IN (:...airports) OR destination IN (:...airports)', { airports })
    .execute();
}

export function getDataSource(app: INestApplication): DataSource {
  return app.get(DataSource);
}

export function getRedis(app: INestApplication): Redis {
  return app.get<Redis>(REDIS_CLIENT);
}

export interface SeatLockFixture {
  ttlMs?: number;
  /** A random seat outside any flight when absent. */
  seatId?: string;
  sessionId?: string;
}

/** Writes a lock with the spec contract (value `{ sessionId, expiresAt }`) and returns its key. */
export async function putSeatLock(
  redis: Redis,
  flightId: string,
  { ttlMs = 60_000, seatId = randomUUID(), sessionId = randomUUID() }: SeatLockFixture = {},
): Promise<string> {
  const key = lockKey(flightId, seatId);
  const value = JSON.stringify({
    sessionId,
    expiresAt: new Date(Date.now() + ttlMs).toISOString(),
  });
  await redis.set(key, value, 'PX', ttlMs);
  return key;
}
