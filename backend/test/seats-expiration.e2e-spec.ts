import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { io, type Socket } from 'socket.io-client';
import type { DataSource } from 'typeorm';
import type Redis from 'ioredis';
import {
  FLIGHT_AVAILABILITY_CHANGED,
  FLIGHT_JOIN,
  FLIGHTS_SUBSCRIBE,
  SEAT_RELEASED,
  SeatReleaseReason,
  SeatStatus,
  type FlightAvailabilityChangedPayload,
  type FlightSeatMapDTO,
  type SeatDTO,
  type SeatReleasedPayload,
} from '@skysworn/shared';
import { addDaysUtc, todayUtc } from '../src/common/validation/calendar-date';
import type { Flight } from '../src/flights/flight.entity';
import {
  EXPIRATIONS_KEY,
  expirationMember,
  HOLDERS_KEY,
  lockKey,
  sessionLocksKey,
} from '../src/seats/seat-lock.keys';
import { Seat } from '../src/seats/seat.entity';
import {
  deleteFlightsOnRoutes,
  getDataSource,
  getRedis,
  insertFlight,
} from './support/flights.fixtures';
import { TEST_ENV } from './test-env';

/** Routes reserved for this file so it never clashes with other test data. */
const ORIGIN = 'EXA';
const DESTINATION = 'EXB';
const day = addDaysUtc(todayUtc(), 5);

const SEATS_PER_FLIGHT = 12;
const BOOKED_PER_FLIGHT = 2;
const TTL_SECONDS = 1;
const SWEEP_INTERVAL_MS = 200;
/** TTL + two sweeps + slack: the spec allows up to 7 s with the default 5 s interval. */
const EXPIRY_TIMEOUT_MS = 4000;

const OVERRIDES = {
  SEAT_LOCK_TTL_SECONDS: String(TTL_SECONDS),
  SEAT_LOCK_SWEEP_INTERVAL_MS: String(SWEEP_INTERVAL_MS),
};

describe('Expiration of seat locks by the worker (e2e, real sweep, TTL 1 s)', () => {
  let app: INestApplication;
  let url: string;
  let db: DataSource;
  let redis: Redis;
  let flightNumber = 0;
  const flights: Flight[] = [];
  const sockets: Socket[] = [];
  const previous = Object.fromEntries(Object.keys(OVERRIDES).map((k) => [k, process.env[k]]));

  beforeAll(async () => {
    // ConfigModule reads the environment when AppModule is imported, so set it before the dynamic import.
    Object.assign(process.env, OVERRIDES);
    const { createApp } = await import('../src/app.factory');
    app = await createApp({ logger: false });
    await app.listen(0);
    url = `http://localhost:${(app.getHttpServer().address() as AddressInfo).port}`;
    db = getDataSource(app);
    redis = getRedis(app);
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);
  });

  afterEach(() => {
    for (const socket of sockets.splice(0)) socket.disconnect();
  });

  afterAll(async () => {
    for (const flight of flights) {
      const keys = await redis.keys(`*${flight.id}*`);
      if (keys.length > 0) await redis.del(...keys);
      const members = (await redis.zrange(EXPIRATIONS_KEY, 0, -1)).filter((m) =>
        m.startsWith(`${flight.id}:`),
      );
      if (members.length > 0) await redis.zrem(EXPIRATIONS_KEY, ...members);
    }
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);
    await app.close();
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  async function newFlight(): Promise<{ flight: Flight; seats: Seat[] }> {
    flightNumber += 1;
    const flight = await insertFlight(db, {
      flightNumber: `EX-${flightNumber}`,
      origin: ORIGIN,
      destination: DESTINATION,
      departureTime: `${day}T09:${String(flightNumber).padStart(2, '0')}:00Z`,
      seats: SEATS_PER_FLIGHT,
      bookedSeats: BOOKED_PER_FLIGHT,
    });
    flights.push(flight);
    const seats = await db.getRepository(Seat).find({
      where: { flightId: flight.id, status: 'AVAILABLE' },
      order: { rowNumber: 'ASC', columnLetter: 'ASC' },
    });
    return { flight, seats };
  }

  async function connect(): Promise<Socket> {
    const socket = io(url, {
      transports: ['websocket'],
      extraHeaders: { origin: TEST_ENV.FRONTEND_ORIGIN },
      forceNew: true,
      reconnection: false,
    });
    sockets.push(socket);
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('connect_error', reject);
    });
    return socket;
  }

  /** Every `event` payload of one flight that reaches the socket. */
  function collect<T extends { flightId: string }>(
    socket: Socket,
    event: string,
    flightId: string,
  ) {
    const received: T[] = [];
    socket.on(event, (payload: T) => {
      if (payload.flightId === flightId) received.push(payload);
    });
    return received;
  }

  async function until(condition: () => boolean | Promise<boolean>, timeoutMs = EXPIRY_TIMEOUT_MS) {
    const deadline = Date.now() + timeoutMs;
    while (!(await condition())) {
      if (Date.now() > deadline) throw new Error(`Condition not met within ${timeoutMs} ms`);
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }

  const lock = (flightId: string, seatId: string, sessionId: string) =>
    request(url).post(`/api/flights/${flightId}/seats/${seatId}/lock`).send({ sessionId });

  it('an expired lock is released by the sweep: seat.released EXPIRED to the room and the availability to the feed', async () => {
    const { flight, seats } = await newFlight();
    const room = await connect();
    await expect(room.emitWithAck(FLIGHT_JOIN, { flightId: flight.id })).resolves.toBe(true);
    const feed = await connect();
    await expect(feed.emitWithAck(FLIGHTS_SUBSCRIBE)).resolves.toBe(true);
    const released = collect<SeatReleasedPayload>(room, SEAT_RELEASED, flight.id);
    const availability = collect<FlightAvailabilityChangedPayload>(
      feed,
      FLIGHT_AVAILABILITY_CHANGED,
      flight.id,
    );
    const free = SEATS_PER_FLIGHT - BOOKED_PER_FLIGHT;

    const locked = await lock(flight.id, seats[0].id, randomUUID()).expect(200);
    const lockedAt = Date.now();
    expect((locked.body as SeatDTO).status).toBe(SeatStatus.LOCKED);
    await until(() => availability.some((p) => p.availableSeats === free - 1));

    await until(() => released.length > 0);

    expect(Date.now() - lockedAt).toBeGreaterThanOrEqual(TTL_SECONDS * 1000 - 50);
    expect(released).toEqual([
      { flightId: flight.id, seatId: seats[0].id, reason: SeatReleaseReason.EXPIRED },
    ]);
    await until(() => availability.at(-1)?.availableSeats === free);
  });

  it('after the sweep no index keeps the lock, the map shows the seat available and another session can lock it', async () => {
    const { flight, seats } = await newFlight();
    const [owner, next] = [randomUUID(), randomUUID()];
    const member = expirationMember(flight.id, seats[1].id);
    await lock(flight.id, seats[1].id, owner).expect(200);
    await redis.pexpire(sessionLocksKey(flight.id, owner), 60_000);

    await until(async () => (await redis.zscore(EXPIRATIONS_KEY, member)) === null);

    expect(await redis.exists(lockKey(flight.id, seats[1].id))).toBe(0);
    expect(await redis.hexists(HOLDERS_KEY, member)).toBe(0);
    expect(await redis.exists(sessionLocksKey(flight.id, owner))).toBe(0);
    const expired = await redis.zrangebyscore(EXPIRATIONS_KEY, '-inf', Date.now() - 1000);
    expect(expired.filter((m) => m.startsWith(`${flight.id}:`))).toEqual([]);

    const map = await request(url).get(`/api/flights/${flight.id}/seats`).expect(200);
    const seat = (map.body as FlightSeatMapDTO).seats.find((s) => s.id === seats[1].id);
    expect(seat).toMatchObject({ status: SeatStatus.AVAILABLE, lockedBy: null });

    const relocked = await lock(flight.id, seats[1].id, next).expect(200);
    expect((relocked.body as SeatDTO).status).toBe(SeatStatus.LOCKED);
  });

  it('a seat released by hand before it expires is never released again by the sweep', async () => {
    const { flight, seats } = await newFlight();
    const sessionId = randomUUID();
    const room = await connect();
    await expect(room.emitWithAck(FLIGHT_JOIN, { flightId: flight.id })).resolves.toBe(true);
    const released = collect<SeatReleasedPayload>(room, SEAT_RELEASED, flight.id);

    await lock(flight.id, seats[2].id, sessionId).expect(200);
    await request(url)
      .delete(`/api/flights/${flight.id}/seats/${seats[2].id}/lock`)
      .set('x-session-id', sessionId)
      .expect(200);
    await new Promise((resolve) => setTimeout(resolve, TTL_SECONDS * 1000 + 3 * SWEEP_INTERVAL_MS));

    expect(released).toEqual([
      { flightId: flight.id, seatId: seats[2].id, reason: SeatReleaseReason.MANUAL },
    ]);
  });
});
