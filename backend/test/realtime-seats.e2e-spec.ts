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
  FLIGHT_LEAVE,
  FLIGHT_STATUS_CHANGED,
  FLIGHTS_SUBSCRIBE,
  FLIGHTS_UNSUBSCRIBE,
  hashSessionId,
  SEAT_LOCKED,
  SEAT_RELEASED,
  SeatReleaseReason,
  type FlightAvailabilityChangedPayload,
  type SeatDTO,
  type SeatLockedPayload,
  type SeatReleasedPayload,
} from '@skysworn/shared';
import { createApp } from '../src/app.factory';
import { addDaysUtc, todayUtc } from '../src/common/validation/calendar-date';
import type { Flight } from '../src/flights/flight.entity';
import { EXPIRATIONS_KEY } from '../src/seats/seat-lock.keys';
import { Seat } from '../src/seats/seat.entity';
import {
  deleteFlightsOnRoutes,
  getDataSource,
  getRedis,
  insertFlight,
} from './support/flights.fixtures';
import { TEST_ENV } from './test-env';

/** Routes reserved for this file so it never clashes with other test data. */
const ORIGIN = 'RSA';
const DESTINATION = 'RSB';
const day = addDaysUtc(todayUtc(), 4);

const SEATS_PER_FLIGHT = 12;
const BOOKED_PER_FLIGHT = 2;

describe('Realtime seat rooms (e2e, real socket.io clients)', () => {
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
      if (members.length > 0) await redis.zrem(EXPIRATIONS_KEY, ...members);
    }
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);
    await app.close();
  });

  async function newFlight(): Promise<{ flight: Flight; seats: Seat[] }> {
    flightNumber += 1;
    const flight = await insertFlight(db, {
      flightNumber: `RS-${flightNumber}`,
      origin: ORIGIN,
      destination: DESTINATION,
      departureTime: `${day}T08:${String(flightNumber).padStart(2, '0')}:00Z`,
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

  function next<T>(socket: Socket, event: string): Promise<T> {
    return new Promise((resolve) => socket.once(event, resolve));
  }

  /**
   * The next availability change of one flight: it is computed after the HTTP answer, so a
   * late one from an earlier case may still be on its way to a feed subscriber.
   */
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

  /** Every event a socket gets, by name. */
  function record(socket: Socket): Array<[string, unknown]> {
    const received: Array<[string, unknown]> = [];
    socket.onAny((event: string, payload: unknown) => received.push([event, payload]));
    return received;
  }

  /**
   * A round trip with no side effect: one connection delivers its frames in order, so once it
   * answers, every event emitted before it has already arrived.
   */
  const drain = (socket: Socket) => socket.emitWithAck(FLIGHTS_UNSUBSCRIBE);

  const lock = (flightId: string, seatId: string, sessionId: string) =>
    request(url).post(`/api/flights/${flightId}/seats/${seatId}/lock`).send({ sessionId });

  const release = (flightId: string, seatId: string, sessionId: string) =>
    request(url)
      .delete(`/api/flights/${flightId}/seats/${seatId}/lock`)
      .set('x-session-id', sessionId);

  describe('flight.join and flight.leave', () => {
    it.each([
      ['a non-UUID string', { flightId: 'not-a-uuid' }],
      ['a UUID v1', { flightId: 'c232ab00-9414-11ec-b3c8-9f6bdeced846' }],
      ['a UUID with a trailing character', { flightId: `${randomUUID()}x` }],
      ['a number', { flightId: 42 }],
      ['a missing flightId', {}],
      ['no payload', undefined],
      ['a bare string', 'flight'],
    ])('rejects %s with false', async (_label, payload) => {
      const socket = await connect();
      await expect(socket.emitWithAck(FLIGHT_JOIN, payload)).resolves.toBe(false);
      await expect(socket.emitWithAck(FLIGHT_LEAVE, payload)).resolves.toBe(false);
    });

    it('a rejected join leaves the socket out of every flight room', async () => {
      const { flight, seats } = await newFlight();
      const watcher = await joined(flight.id);
      const rejected = await connect();
      await expect(
        rejected.emitWithAck(FLIGHT_JOIN, { flightId: `flight:${flight.id}` }),
      ).resolves.toBe(false);
      const rejectedEvents = record(rejected);
      const watched = next(watcher, SEAT_LOCKED);

      await lock(flight.id, seats[0].id, randomUUID()).expect(200);
      await watched;
      await drain(rejected);

      expect(rejectedEvents).toEqual([]);
    });

    it('a client stops receiving after flight.leave', async () => {
      const { flight, seats } = await newFlight();
      const watcher = await joined(flight.id);
      const leaver = await joined(flight.id);
      await expect(leaver.emitWithAck(FLIGHT_LEAVE, { flightId: flight.id })).resolves.toBe(true);
      const leaverEvents = record(leaver);
      const watched = next(watcher, SEAT_LOCKED);

      await lock(flight.id, seats[0].id, randomUUID()).expect(200);
      await watched;
      await drain(leaver);

      expect(leaverEvents).toEqual([]);
    });

    it('joining another flight leaves the previous one: one flight room per socket', async () => {
      const first = await newFlight();
      const second = await newFlight();
      const firstWatcher = await joined(first.flight.id);
      const mover = await joined(first.flight.id);
      await expect(mover.emitWithAck(FLIGHT_JOIN, { flightId: second.flight.id })).resolves.toBe(
        true,
      );
      const moverEvents = record(mover);
      const firstWatched = next(firstWatcher, SEAT_LOCKED);

      await lock(first.flight.id, first.seats[0].id, randomUUID()).expect(200);
      await firstWatched;
      await lock(second.flight.id, second.seats[0].id, randomUUID()).expect(200);
      await drain(mover);

      expect(
        moverEvents.map(([event, payload]) => [event, (payload as SeatLockedPayload).flightId]),
      ).toEqual([[SEAT_LOCKED, second.flight.id]]);
    });

    it('joining the same flight twice delivers each event once', async () => {
      const { flight, seats } = await newFlight();
      const socket = await joined(flight.id);
      await expect(socket.emitWithAck(FLIGHT_JOIN, { flightId: flight.id })).resolves.toBe(true);
      const events = record(socket);

      await lock(flight.id, seats[0].id, randomUUID()).expect(200);
      await drain(socket);

      expect(events.map(([event]) => event)).toEqual([SEAT_LOCKED]);
    });

    it('a flight room does not take the socket out of flights:feed', async () => {
      const { flight, seats } = await newFlight();
      const socket = await feedSubscriber();
      await expect(socket.emitWithAck(FLIGHT_JOIN, { flightId: flight.id })).resolves.toBe(true);
      const availability = nextAvailability(socket, flight.id);

      await lock(flight.id, seats[0].id, randomUUID()).expect(200);

      await expect(availability).resolves.toMatchObject({ flightId: flight.id });
    });
  });

  describe('seat.locked and seat.released', () => {
    it('only members of flight:{id} get seat.locked, with the exact payload', async () => {
      const { flight, seats } = await newFlight();
      const other = await newFlight();
      const [first, second] = await Promise.all([joined(flight.id), joined(flight.id)]);
      const elsewhere = await joined(other.flight.id);
      const feedOnly = await feedSubscriber();
      const bystander = await connect();
      const outsiders = [elsewhere, feedOnly, bystander];
      const outsiderEvents = outsiders.map(record);
      const received = Promise.all([
        next<SeatLockedPayload>(first, SEAT_LOCKED),
        next<SeatLockedPayload>(second, SEAT_LOCKED),
      ]);
      const sessionId = randomUUID();

      const res = await lock(flight.id, seats[0].id, sessionId).expect(200);

      const seat = res.body as SeatDTO;
      const expected: SeatLockedPayload = {
        flightId: flight.id,
        seatId: seats[0].id,
        lockedBy: await hashSessionId(sessionId),
        lockExpiresAt: seat.lockExpiresAt as string,
      };
      const [a, b] = await received;
      expect(a).toStrictEqual(expected);
      expect(b).toStrictEqual(expected);
      expect(JSON.stringify(a)).not.toContain(sessionId);
      await Promise.all(outsiders.map(drain));
      for (const events of outsiderEvents) {
        expect(events.filter(([event]) => event === SEAT_LOCKED)).toEqual([]);
      }
    });

    it('relocking a seat the session already holds sends nothing new', async () => {
      const { flight, seats } = await newFlight();
      const socket = await joined(flight.id);
      const sessionId = randomUUID();
      await lock(flight.id, seats[0].id, sessionId).expect(200);
      await drain(socket);
      const events = record(socket);

      await lock(flight.id, seats[0].id, sessionId).expect(200);
      await drain(socket);

      expect(events).toEqual([]);
    });

    it('a manual release reaches the room as seat.released MANUAL, with the exact payload', async () => {
      const { flight, seats } = await newFlight();
      const sessionId = randomUUID();
      await lock(flight.id, seats[0].id, sessionId).expect(200);
      const [watcher, elsewhere] = await Promise.all([
        joined(flight.id),
        joined((await newFlight()).flight.id),
      ]);
      const elsewhereEvents = record(elsewhere);
      const released = next<SeatReleasedPayload>(watcher, SEAT_RELEASED);

      await release(flight.id, seats[0].id, sessionId).expect(200);

      await expect(released).resolves.toStrictEqual({
        flightId: flight.id,
        seatId: seats[0].id,
        reason: SeatReleaseReason.MANUAL,
      });
      await drain(elsewhere);
      expect(elsewhereEvents.filter(([event]) => event === SEAT_RELEASED)).toEqual([]);
    });

    it('a failed release (403) sends nothing to the room', async () => {
      const { flight, seats } = await newFlight();
      await lock(flight.id, seats[0].id, randomUUID()).expect(200);
      const socket = await joined(flight.id);
      const events = record(socket);

      await release(flight.id, seats[0].id, randomUUID()).expect(403);
      await drain(socket);

      expect(events).toEqual([]);
    });
  });

  describe('flight.availability_changed', () => {
    it('reaches flights:feed with the recomputed count after a lock and after a release', async () => {
      const { flight, seats } = await newFlight();
      const feed = await feedSubscriber();
      const sessionId = randomUUID();
      const free = SEATS_PER_FLIGHT - BOOKED_PER_FLIGHT;

      const afterLock = nextAvailability(feed, flight.id);
      await lock(flight.id, seats[0].id, sessionId).expect(200);
      await expect(afterLock).resolves.toStrictEqual({
        flightId: flight.id,
        availableSeats: free - 1,
      });

      const afterSecondLock = nextAvailability(feed, flight.id);
      await lock(flight.id, seats[1].id, randomUUID()).expect(200);
      await expect(afterSecondLock).resolves.toStrictEqual({
        flightId: flight.id,
        availableSeats: free - 2,
      });

      const afterRelease = nextAvailability(feed, flight.id);
      await release(flight.id, seats[0].id, sessionId).expect(200);
      await expect(afterRelease).resolves.toStrictEqual({
        flightId: flight.id,
        availableSeats: free - 1,
      });
    });

    it('matches availableSeats from GET /api/flights for the same flight', async () => {
      const { flight, seats } = await newFlight();
      const feed = await feedSubscriber();
      const availability = nextAvailability(feed, flight.id);

      await lock(flight.id, seats[0].id, randomUUID()).expect(200);

      const { availableSeats } = await availability;
      const search = await request(url)
        .get('/api/flights')
        .query({
          tripType: 'ONE_WAY',
          origin: ORIGIN,
          destination: DESTINATION,
          departureDate: day,
        })
        .expect(200);
      const listed = (
        search.body as { outbound: Array<{ id: string; availableSeats: number }> }
      ).outbound.find((f) => f.id === flight.id);
      expect(listed?.availableSeats).toBe(availableSeats);
    });

    it('a socket only in the flight room does not get it', async () => {
      const { flight, seats } = await newFlight();
      const feed = await feedSubscriber();
      const roomOnly = await joined(flight.id);
      const roomEvents = record(roomOnly);
      const availability = nextAvailability(feed, flight.id);

      await lock(flight.id, seats[0].id, randomUUID()).expect(200);
      await availability;
      await drain(roomOnly);

      expect(roomEvents.map(([event]) => event)).toEqual([SEAT_LOCKED]);
    });
  });

  describe('flight.status_changed in the flight room', () => {
    const patchStatus = (flightId: string, status: string) =>
      request(url)
        .patch(`/api/flights/${flightId}/status`)
        .set('Content-Type', 'application/json')
        .send({ status })
        .expect(200);

    it('reaches a member of flight:{id} that never subscribed to the feed', async () => {
      const { flight } = await newFlight();
      const member = await joined(flight.id);
      const status = next(member, FLIGHT_STATUS_CHANGED);

      await patchStatus(flight.id, 'CANCELLED');

      await expect(status).resolves.toMatchObject({ flightId: flight.id, status: 'CANCELLED' });
    });

    it('a socket in both rooms gets it once; another flight room gets nothing', async () => {
      const { flight } = await newFlight();
      const both = await feedSubscriber();
      await expect(both.emitWithAck(FLIGHT_JOIN, { flightId: flight.id })).resolves.toBe(true);
      const elsewhere = await joined((await newFlight()).flight.id);
      const bothEvents = record(both);
      const elsewhereEvents = record(elsewhere);

      await patchStatus(flight.id, 'DELAYED');
      await Promise.all([drain(both), drain(elsewhere)]);

      expect(bothEvents.map(([event]) => event)).toEqual([FLIGHT_STATUS_CHANGED]);
      expect(elsewhereEvents).toEqual([]);
    });
  });
});
