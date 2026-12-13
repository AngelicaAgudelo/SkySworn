import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { io, type Socket } from 'socket.io-client';
import type { DataSource } from 'typeorm';
import {
  FLIGHT_STATUS_CHANGED,
  FLIGHTS_SUBSCRIBE,
  FLIGHTS_UNSUBSCRIBE,
  type FlightStatusChangedPayload,
} from '@skysworn/shared';
import { createApp } from '../src/app.factory';
import { addDaysUtc, todayUtc } from '../src/common/validation/calendar-date';
import { deleteFlightsOnRoutes, getDataSource, insertFlight } from './support/flights.fixtures';
import { TEST_ENV } from './test-env';

/** Routes reserved for this file so it never clashes with other test data. */
const ORIGIN = 'TRA';
const DESTINATION = 'TRB';

describe('Realtime gateway (e2e, real socket.io clients)', () => {
  let app: INestApplication;
  let db: DataSource;
  let url: string;
  let flightId: string;
  const sockets: Socket[] = [];

  beforeAll(async () => {
    app = await createApp({ logger: false });
    await app.listen(0);
    url = `http://localhost:${(app.getHttpServer().address() as AddressInfo).port}`;
    db = getDataSource(app);
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);
    const flight = await insertFlight(db, {
      flightNumber: 'TR-RT-1',
      origin: ORIGIN,
      destination: DESTINATION,
      departureTime: `${addDaysUtc(todayUtc(), 3)}T10:00:00Z`,
    });
    flightId = flight.id;
  });

  afterEach(() => {
    for (const socket of sockets.splice(0)) socket.disconnect();
  });

  afterAll(async () => {
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);
    await app.close();
  });

  function open(origin: string = TEST_ENV.FRONTEND_ORIGIN): Socket {
    const socket = io(url, {
      transports: ['websocket'],
      extraHeaders: { origin },
      forceNew: true,
      reconnection: false,
    });
    sockets.push(socket);
    return socket;
  }

  async function connect(): Promise<Socket> {
    const socket = open();
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('connect_error', reject);
    });
    return socket;
  }

  async function subscribed(): Promise<Socket> {
    const socket = await connect();
    await expect(socket.emitWithAck(FLIGHTS_SUBSCRIBE)).resolves.toBe(true);
    return socket;
  }

  function nextStatusChange(socket: Socket): Promise<FlightStatusChangedPayload> {
    return new Promise((resolve) => socket.once(FLIGHT_STATUS_CHANGED, resolve));
  }

  /**
   * Collects every status event a socket gets. A round trip issued after the PATCH answers
   * proves nothing is still in flight: one connection delivers its frames in order.
   */
  function record(socket: Socket): FlightStatusChangedPayload[] {
    const received: FlightStatusChangedPayload[] = [];
    socket.on(FLIGHT_STATUS_CHANGED, (payload: FlightStatusChangedPayload) =>
      received.push(payload),
    );
    return received;
  }
  const drain = (socket: Socket) => socket.emitWithAck(FLIGHTS_UNSUBSCRIBE);

  const patchStatus = (status: string) =>
    request(app.getHttpServer())
      .patch(`/api/flights/${flightId}/status`)
      .set('Content-Type', 'application/json')
      .send({ status })
      .expect(200);

  async function updatedAtOf(id: string): Promise<string> {
    const [row] = await db.query<Array<{ updated_at: Date }>>(
      'SELECT updated_at FROM flights WHERE id = $1',
      [id],
    );
    return row.updated_at.toISOString();
  }

  it('two subscribed clients receive the exact payload after a PATCH', async () => {
    const [first, second] = await Promise.all([subscribed(), subscribed()]);
    const received = Promise.all([nextStatusChange(first), nextStatusChange(second)]);

    await patchStatus('DELAYED');

    const expected: FlightStatusChangedPayload = {
      flightId,
      status: 'DELAYED',
      updatedAt: await updatedAtOf(flightId),
    };
    const [a, b] = await received;
    expect(a).toStrictEqual(expected);
    expect(b).toStrictEqual(expected);
    expect(Object.keys(a).sort()).toEqual(['flightId', 'status', 'updatedAt']);
  });

  it('a connected client that never subscribed receives nothing', async () => {
    const watcher = await subscribed();
    const bystander = await connect();
    const bystanderEvents = record(bystander);
    const watched = nextStatusChange(watcher);

    await patchStatus('CANCELLED');
    await watched;
    await drain(bystander);

    expect(bystanderEvents).toEqual([]);
  });

  it('a client stops receiving after flights:unsubscribe', async () => {
    const watcher = await subscribed();
    const leaver = await subscribed();
    await expect(leaver.emitWithAck(FLIGHTS_UNSUBSCRIBE)).resolves.toBe(true);
    const leaverEvents = record(leaver);
    const watched = nextStatusChange(watcher);

    await patchStatus('SCHEDULED');
    await watched;
    await drain(leaver);

    expect(leaverEvents).toEqual([]);
  });

  it('subscribing twice delivers each event once', async () => {
    const socket = await subscribed();
    await expect(socket.emitWithAck(FLIGHTS_SUBSCRIBE)).resolves.toBe(true);
    const events = record(socket);

    await patchStatus('SOLD_OUT');
    await drain(socket);

    expect(events.map((e) => e.status)).toEqual(['SOLD_OUT']);
  });

  it('room messages are not throttled by the HTTP rate limit', async () => {
    const clients = await Promise.all([connect(), connect()]);
    // Well past THROTTLE_LIMIT (100/min): a shared bucket would leave the second client without acks.
    for (const socket of clients) {
      for (let i = 0; i < 60; i += 1) {
        await expect(socket.timeout(2000).emitWithAck(FLIGHTS_SUBSCRIBE)).resolves.toBe(true);
      }
    }
  });

  it('rejects the handshake from an origin other than FRONTEND_ORIGIN', async () => {
    const socket = open('http://evil.example');
    await expect(
      new Promise((resolve, reject) => {
        socket.once('connect', () => resolve('connected'));
        socket.once('connect_error', reject);
      }),
    ).rejects.toThrow();
    expect(socket.connected).toBe(false);
  });
});
