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
  FLIGHT_STATUS_CHANGED,
  FLIGHTS_SUBSCRIBE,
  FLIGHTS_UNSUBSCRIBE,
  FlightStatus,
  SEAT_BOOKED,
  type CreateBookingRequest,
  type FlightAvailabilityChangedPayload,
  type FlightStatusChangedPayload,
  type SeatBookedPayload,
} from '@skysworn/shared';
import { createApp } from '../src/app.factory';
import { addDaysUtc, todayUtc } from '../src/common/validation/calendar-date';
import type { Flight } from '../src/flights/flight.entity';
import { EXPIRATIONS_KEY, HOLDERS_KEY } from '../src/seats/seat-lock.keys';
import { Seat } from '../src/seats/seat.entity';
import {
  deleteFlightsOnRoutes,
  getDataSource,
  getRedis,
  insertFlight,
} from './support/flights.fixtures';
import { TEST_ENV } from './test-env';

/** Routes reserved for this file so it never clashes with other test data. */
const ORIGIN = 'BRT';
const DESTINATION = 'BRU';
const day = addDaysUtc(todayUtc(), 6);

describe('Booking real-time events (e2e, real socket.io clients)', () => {
  let app: INestApplication;
  let url: string;
  let db: DataSource;
  let redis: Redis;
  let flightNumber = 0;
  const flights: Flight[] = [];
  const sockets: Socket[] = [];

  beforeAll(async () => {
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
      if (members.length > 0) {
        await redis.zrem(EXPIRATIONS_KEY, ...members);
        await redis.hdel(HOLDERS_KEY, ...members);
      }
    }
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);
    await app.close();
  });

  /** `seats` in total, the first `bookedSeats` already BOOKED; `free` lists the others. */
  async function newFlight(seats: number, bookedSeats: number) {
    flightNumber += 1;
    const flight = await insertFlight(db, {
      flightNumber: `BR-${flightNumber}`,
      origin: ORIGIN,
      destination: DESTINATION,
      departureTime: `${day}T07:${String(flightNumber).padStart(2, '0')}:00Z`,
      seats,
      bookedSeats,
    });
    flights.push(flight);
    const free = await db.getRepository(Seat).find({
      where: { flightId: flight.id, status: 'AVAILABLE' },
      order: { rowNumber: 'ASC', columnLetter: 'ASC' },
    });
    return { flight, free };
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

  async function joined(flightId: string): Promise<Socket> {
    const socket = await connect();
    await expect(socket.emitWithAck(FLIGHT_JOIN, { flightId })).resolves.toBe(true);
    return socket;
  }

  async function feedSubscriber(): Promise<Socket> {
    const socket = await connect();
    await expect(socket.emitWithAck(FLIGHTS_SUBSCRIBE)).resolves.toBe(true);
    return socket;
  }

  /** Every event a socket gets, in arrival order. */
  function record(socket: Socket): Array<[string, unknown]> {
    const received: Array<[string, unknown]> = [];
    socket.onAny((event: string, payload: unknown) => received.push([event, payload]));
    return received;
  }

  /** Events of one flight only: other cases may still be delivering theirs to the feed. */
  function ofFlight(received: Array<[string, unknown]>, flightId: string) {
    return received.filter(
      ([, payload]) => (payload as { flightId?: string }).flightId === flightId,
    );
  }

  /** The availability is computed after the HTTP answer, so it is awaited by flight. */
  function nextAvailability(
    socket: Socket,
    flightId: string,
  ): Promise<FlightAvailabilityChangedPayload> {
    return new Promise((resolve) => {
      const listener = (payload: FlightAvailabilityChangedPayload) => {
        if (payload.flightId !== flightId) return;
        socket.off(FLIGHT_AVAILABILITY_CHANGED, listener);
        resolve(payload);
      };
      socket.on(FLIGHT_AVAILABILITY_CHANGED, listener);
    });
  }

  /**
   * A round trip with no side effect: one connection delivers its frames in order, so once it
   * answers, every event emitted before it has already arrived.
   */
  const drain = (socket: Socket) => socket.emitWithAck(FLIGHTS_UNSUBSCRIBE);

  const lock = (flightId: string, seatId: string, sessionId: string) =>
    request(url)
      .post(`/api/flights/${flightId}/seats/${seatId}/lock`)
      .send({ sessionId })
      .expect(200);

  function body(flightId: string, seatIds: string[]): CreateBookingRequest {
    return {
      flightId,
      contactEmail: 'ana@example.com',
      passengers: seatIds.map((seatId, i) => ({
        seatId,
        fullName: `Pasajero ${'ABCDEF'[i]}`,
        documentNumber: `CC10293847${i}`,
        extraBaggageCount: 0,
      })),
      payment: {
        cardHolder: 'Ana Pérez',
        cardNumber: '4242424242424242',
        expiry: '12/99',
        cvv: '987',
      },
    };
  }

  function book(flightId: string, seatIds: string[], sessionId: string, key = randomUUID()) {
    return request(url)
      .post('/api/bookings')
      .set('x-session-id', sessionId)
      .set('idempotency-key', key)
      .send(body(flightId, seatIds));
  }

  /**
   * With a feed subscriber, waits for the availability of each lock, so that a late one is never
   * mistaken for the availability of the purchase (both carry the same count: a lock becomes BOOKED).
   */
  async function lockAll(flightId: string, seatIds: string[], sessionId: string, feed?: Socket) {
    for (const seatId of seatIds) {
      const settled = feed ? nextAvailability(feed, flightId) : undefined;
      await lock(flightId, seatId, sessionId);
      await settled;
    }
  }

  async function flightRow(flightId: string): Promise<{ status: string; updatedAt: Date }> {
    const [row] = await db.query(
      `SELECT status, updated_at AS "updatedAt" FROM flights WHERE id = $1`,
      [flightId],
    );
    return row;
  }

  describe('seat.booked', () => {
    it('reaches only the members of flight:{id}, with every purchased seat', async () => {
      const { flight, free } = await newFlight(6, 0);
      const other = await newFlight(6, 0);
      const sessionId = randomUUID();
      const seatIds = [free[0].id, free[1].id];
      await lockAll(flight.id, seatIds, sessionId);

      const memberA = await joined(flight.id);
      const memberB = await joined(flight.id);
      const outsider = await joined(other.flight.id);
      const feedOnly = await feedSubscriber();
      const [a, b, outside, feed] = [memberA, memberB, outsider, feedOnly].map(record);
      const availability = nextAvailability(feedOnly, flight.id);

      await book(flight.id, seatIds, sessionId).expect(201);
      await availability;
      await Promise.all([memberA, memberB, outsider, feedOnly].map(drain));

      const expected: SeatBookedPayload = { flightId: flight.id, seatIds };
      for (const received of [a, b]) {
        expect(received.filter(([event]) => event === SEAT_BOOKED)).toEqual([
          [SEAT_BOOKED, expected],
        ]);
      }
      expect(outside.filter(([event]) => event === SEAT_BOOKED)).toEqual([]);
      expect(feed.filter(([event]) => event === SEAT_BOOKED)).toEqual([]);
      expect(JSON.stringify(a)).not.toContain(sessionId);
    });

    it('is not sent again by an idempotent replay', async () => {
      const { flight, free } = await newFlight(6, 0);
      const sessionId = randomUUID();
      const key = randomUUID();
      await lockAll(flight.id, [free[0].id], sessionId);
      const member = await joined(flight.id);
      const received = record(member);

      await book(flight.id, [free[0].id], sessionId, key).expect(201);
      await book(flight.id, [free[0].id], sessionId, key).expect(200);
      await drain(member);

      expect(received.filter(([event]) => event === SEAT_BOOKED)).toHaveLength(1);
    });

    it('is not sent when the purchase is rejected (409, lock of another session)', async () => {
      const { flight, free } = await newFlight(6, 0);
      await lockAll(flight.id, [free[0].id], randomUUID());
      const member = await joined(flight.id);
      const received = record(member);

      await book(flight.id, [free[0].id], randomUUID()).expect(409);
      await drain(member);

      expect(received.filter(([event]) => event === SEAT_BOOKED)).toEqual([]);
    });
  });

  describe('flight.availability_changed', () => {
    it('reaches flights:feed with the seats left after the purchase', async () => {
      // 10 seats, 2 BOOKED; 2 bought now and 1 held by another session → 10 − 4 − 1 = 5.
      const { flight, free } = await newFlight(10, 2);
      const buyer = randomUUID();
      const feed = await feedSubscriber();
      await lockAll(flight.id, [free[0].id, free[1].id], buyer, feed);
      await lockAll(flight.id, [free[2].id], randomUUID(), feed);
      const availability = nextAvailability(feed, flight.id);

      await book(flight.id, [free[0].id, free[1].id], buyer).expect(201);

      await expect(availability).resolves.toEqual({ flightId: flight.id, availableSeats: 5 });
    });
  });

  describe('automatic SOLD_OUT (Q3)', () => {
    it('buying the last seats sells the flight out in PostgreSQL and in both rooms', async () => {
      const { flight, free } = await newFlight(4, 2);
      const sessionId = randomUUID();
      const seatIds = free.map((seat) => seat.id);
      const feed = await feedSubscriber();
      await lockAll(flight.id, seatIds, sessionId, feed);
      const member = await joined(flight.id);
      const [room, feedEvents] = [member, feed].map(record);
      const availability = nextAvailability(feed, flight.id);

      await book(flight.id, seatIds, sessionId).expect(201);
      await expect(availability).resolves.toEqual({ flightId: flight.id, availableSeats: 0 });
      await Promise.all([member, feed].map(drain));

      const row = await flightRow(flight.id);
      expect(row.status).toBe(FlightStatus.SOLD_OUT);
      const statusChanged: FlightStatusChangedPayload = {
        flightId: flight.id,
        status: FlightStatus.SOLD_OUT,
        updatedAt: row.updatedAt.toISOString(),
      };
      // K7: the seats turn BOOKED before the flight is announced as sold out.
      expect(ofFlight(room, flight.id)).toEqual([
        [SEAT_BOOKED, { flightId: flight.id, seatIds }],
        [FLIGHT_STATUS_CHANGED, statusChanged],
      ]);
      expect(
        ofFlight(feedEvents, flight.id).filter(([event]) => event === FLIGHT_STATUS_CHANGED),
      ).toEqual([[FLIGHT_STATUS_CHANGED, statusChanged]]);
    });

    it('a sold-out flight is listed as SOLD_OUT by the API', async () => {
      const { flight, free } = await newFlight(2, 0);
      const sessionId = randomUUID();
      await lockAll(flight.id, [free[0].id, free[1].id], sessionId);

      await book(flight.id, [free[0].id, free[1].id], sessionId).expect(201);

      const seatMap = await request(url).get(`/api/flights/${flight.id}/seats`).expect(200);
      expect(seatMap.body.status).toBe(FlightStatus.SOLD_OUT);
    });

    it('with seats still free, the flight keeps its status and no status change is sent', async () => {
      const { flight, free } = await newFlight(4, 1);
      const sessionId = randomUUID();
      await lockAll(flight.id, [free[0].id], sessionId);
      const member = await joined(flight.id);
      const received = record(member);
      const before = await flightRow(flight.id);

      await book(flight.id, [free[0].id], sessionId).expect(201);
      await drain(member);

      expect(await flightRow(flight.id)).toEqual(before);
      expect(received.filter(([event]) => event === FLIGHT_STATUS_CHANGED)).toEqual([]);
    });

    it('seats held by another session do not count as sold: the flight is not SOLD_OUT', async () => {
      const { flight, free } = await newFlight(3, 0);
      const buyer = randomUUID();
      await lockAll(flight.id, [free[0].id, free[1].id], buyer);
      await lock(flight.id, free[2].id, randomUUID());
      const member = await joined(flight.id);
      const received = record(member);

      await book(flight.id, [free[0].id, free[1].id], buyer).expect(201);
      await drain(member);

      expect((await flightRow(flight.id)).status).toBe(FlightStatus.SCHEDULED);
      expect(received.filter(([event]) => event === FLIGHT_STATUS_CHANGED)).toEqual([]);
    });

    it('an idempotent replay of the sold-out purchase answers 200 and sends nothing', async () => {
      const { flight, free } = await newFlight(1, 0);
      const sessionId = randomUUID();
      const key = randomUUID();
      await lockAll(flight.id, [free[0].id], sessionId);
      await book(flight.id, [free[0].id], sessionId, key).expect(201);
      const member = await joined(flight.id);
      const received = record(member);

      await book(flight.id, [free[0].id], sessionId, key).expect(200);
      await drain(member);

      expect(received).toEqual([]);
    });
  });
});
