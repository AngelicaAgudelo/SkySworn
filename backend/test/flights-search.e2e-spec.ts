import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import type Redis from 'ioredis';
import type { FlightSearchResponseDTO } from '@skysworn/shared';
import { createApp } from '../src/app.factory';
import { addDaysUtc, todayUtc } from '../src/common/validation/calendar-date';
import { seatLockKey } from '../src/seats/seat-lock.keys';
import {
  deleteFlightsOnRoutes,
  getDataSource,
  getRedis,
  insertFlight,
} from './support/flights.fixtures';

/** Rutas exclusivas de este archivo para no chocar con otros datos de prueba. */
const ORIGIN = 'TSA';
const DESTINATION = 'TSB';

describe('GET /api/flights — búsqueda ONE_WAY (e2e)', () => {
  let app: INestApplication;
  let db: DataSource;
  let redis: Redis;
  const day = addDaysUtc(todayUtc(), 2);
  const nextDay = addDaysUtc(day, 1);
  const prevDay = addDaysUtc(day, -1);
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    app = await createApp({ logger: false });
    await app.init();
    db = getDataSource(app);
    redis = getRedis(app);
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);

    // Insertados en desorden para verificar el ORDER BY.
    const fixtures = [
      { key: 'noon', flightNumber: 'TS-NOON', departureTime: `${day}T12:00:00Z`, bookedSeats: 3 },
      { key: 'night', flightNumber: 'TS-NIGHT', departureTime: `${day}T23:30:00Z` },
      { key: 'midnight', flightNumber: 'TS-MIDNIGHT', departureTime: `${day}T00:00:00Z` },
      { key: 'nextDay', flightNumber: 'TS-NEXT', departureTime: `${nextDay}T00:30:00Z` },
      { key: 'prevDay', flightNumber: 'TS-PREV', departureTime: `${prevDay}T23:59:00Z` },
      { key: 'other', flightNumber: 'TS-OTHER', departureTime: `${day}T08:00:00Z` },
    ];
    for (const f of fixtures) {
      const [origin, destination] =
        f.key === 'other' ? [DESTINATION, ORIGIN] : [ORIGIN, DESTINATION];
      const flight = await insertFlight(db, { ...f, origin, destination });
      ids[f.key] = flight.id;
    }

    // 2 bloqueos vigentes del vuelo "noon", 1 de otro vuelo y 1 que vence enseguida.
    await redis.set(seatLockKey(ids.noon, 'seat-a'), 'session-1', 'EX', 60);
    await redis.set(seatLockKey(ids.noon, 'seat-b'), 'session-2', 'EX', 60);
    await redis.set(seatLockKey(ids.night, 'seat-c'), 'session-3', 'EX', 60);
    await redis.set(seatLockKey(ids.noon, 'seat-expired'), 'session-4', 'PX', 50);
    await new Promise((resolve) => setTimeout(resolve, 150));
  });

  afterAll(async () => {
    const keys = await redis.keys('seat-lock:*');
    if (keys.length > 0) await redis.del(...keys);
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);
    await app.close();
  });

  async function search(origin = ORIGIN, destination = DESTINATION) {
    const res = await request(app.getHttpServer())
      .get('/api/flights')
      .query({ tripType: 'ONE_WAY', origin, destination, departureDate: day })
      .expect(200);
    return res.body as FlightSearchResponseDTO;
  }

  it('devuelve solo los vuelos de la ruta en el rango UTC [día 00:00Z, día+1 00:00Z), ordenados', async () => {
    const { outbound } = await search();
    expect(outbound.map((f) => f.flightNumber)).toEqual(['TS-MIDNIGHT', 'TS-NOON', 'TS-NIGHT']);
    const times = outbound.map((f) => Date.parse(f.departureTime));
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });

  it('incluye el vuelo de las 23:30Z y excluye el de las 00:30Z del día siguiente', async () => {
    const { outbound } = await search();
    const numbers = outbound.map((f) => f.flightNumber);
    expect(numbers).toContain('TS-NIGHT');
    expect(numbers).not.toContain('TS-NEXT');
    expect(numbers).not.toContain('TS-PREV');
  });

  it('availableSeats = total − BOOKED − bloqueos vigentes (120 − 3 − 2 = 115)', async () => {
    const { outbound } = await search();
    const noon = outbound.find((f) => f.id === ids.noon);
    expect(noon?.availableSeats).toBe(115);
  });

  it('un bloqueo de otro vuelo solo descuenta en ese vuelo', async () => {
    const { outbound } = await search();
    expect(outbound.find((f) => f.id === ids.night)?.availableSeats).toBe(119);
    expect(outbound.find((f) => f.id === ids.midnight)?.availableSeats).toBe(120);
  });

  it('el FlightDTO expone exactamente los 9 campos públicos', async () => {
    const { outbound } = await search();
    expect(Object.keys(outbound[0]).sort()).toEqual(
      [
        'arrivalTime',
        'availableSeats',
        'basePrice',
        'departureTime',
        'destination',
        'flightNumber',
        'id',
        'origin',
        'status',
      ].sort(),
    );
    expect(outbound[0]).toMatchObject({
      id: ids.midnight,
      origin: ORIGIN,
      destination: DESTINATION,
      departureTime: `${day}T00:00:00.000Z`,
      arrivalTime: `${day}T01:00:00.000Z`,
      basePrice: 200000,
      status: 'SCHEDULED',
    });
    expect(typeof outbound[0].basePrice).toBe('number');
  });

  it('ONE_WAY devuelve inbound = []', async () => {
    expect((await search()).inbound).toEqual([]);
  });

  it("origin=' tsa ' se normaliza y se acepta", async () => {
    const res = await request(app.getHttpServer())
      .get('/api/flights')
      .query({ tripType: 'ONE_WAY', origin: ' tsa ', destination: 'tsb', departureDate: day })
      .expect(200);
    expect((res.body as FlightSearchResponseDTO).outbound).toHaveLength(3);
  });

  it('una ruta sin vuelos devuelve listas vacías', async () => {
    expect(await search('TSB', 'TSZ')).toEqual({ outbound: [], inbound: [] });
  });
});
