import { DataSource } from 'typeorm';
import { buildTypeOrmOptions } from '../src/common/database/typeorm.options';
import { addDaysUtc } from '../src/common/validation/calendar-date';
import { ENTITIES } from '../src/database/entities';
import {
  ALMOST_FULL_AVAILABLE_SEATS,
  buildSeedFlights,
  seedBookedSeatNumbers,
  seedDatabase,
  SEED_AIRPORTS,
} from '../src/database/seed/seed';

const TODAY = '2030-01-10';

describe('Seed (integration)', () => {
  let db: DataSource;

  async function counts() {
    const [{ flights, seats }] = await db.query(
      `SELECT (SELECT COUNT(*) FROM flights)::int AS flights, (SELECT COUNT(*) FROM seats)::int AS seats`,
    );
    return { flights, seats };
  }

  beforeAll(async () => {
    db = new DataSource({
      ...buildTypeOrmOptions(process.env.DATABASE_URL as string),
      entities: ENTITIES,
    });
    await db.initialize();
  });

  afterAll(async () => {
    await db.query(`DELETE FROM flights WHERE flight_number LIKE 'SK%'`);
    await db.destroy();
  });

  it('is idempotent: running it twice leaves the same row counts', async () => {
    const first = await seedDatabase(db, { today: TODAY });
    const afterFirst = await counts();
    const second = await seedDatabase(db, { today: TODAY });
    const afterSecond = await counts();

    const plannedBooked = buildSeedFlights(TODAY).reduce(
      (sum, f) => sum + seedBookedSeatNumbers(f).length,
      0,
    );
    expect(first.flightsInserted).toBeGreaterThan(0);
    expect(first.seatsInserted).toBe(first.flightsInserted * 120);
    expect(first.seatsBooked).toBe(plannedBooked);
    expect(second).toEqual({ flightsInserted: 0, seatsInserted: 0, seatsBooked: 0 });
    expect(afterSecond).toEqual(afterFirst);
  }, 60_000);

  it('every seeded flight has 120 seats, rows 1–3 BUSINESS, and exactly its planned BOOKED seats', async () => {
    const rows: { flight_number: string; total: number; business: number; booked: string[] }[] =
      await db.query(`
        SELECT f.flight_number,
               COUNT(*)::int AS total,
               COUNT(*) FILTER (WHERE s.seat_class = 'BUSINESS')::int AS business,
               COALESCE(array_agg(s.seat_number ORDER BY s.seat_number)
                 FILTER (WHERE s.status = 'BOOKED'), '{}') AS booked
        FROM seats s JOIN flights f ON f.id = s.flight_id
        WHERE f.flight_number LIKE 'SK%'
        GROUP BY f.flight_number`);
    const plan = new Map(buildSeedFlights(TODAY).map((f) => [f.flightNumber, f]));
    expect(rows).toHaveLength(plan.size);
    for (const row of rows) {
      expect(row).toMatchObject({ total: 120, business: 18 });
      const expected = seedBookedSeatNumbers(plan.get(row.flight_number)!).sort();
      expect(row.booked).toEqual(expected);
    }
  });

  it('books the planned seats of flights seeded before the BOOKED pattern existed', async () => {
    await db.query(`
      UPDATE seats SET status = 'AVAILABLE'
      WHERE flight_id IN (SELECT id FROM flights WHERE flight_number LIKE 'SK%')`);

    const result = await seedDatabase(db, { today: TODAY });

    expect(result.flightsInserted).toBe(0);
    expect(result.seatsBooked).toBeGreaterThan(0);
    const [{ booked }] = await db.query(
      `SELECT COUNT(*)::int AS booked FROM seats WHERE status = 'BOOKED'`,
    );
    expect(booked).toBe(result.seatsBooked);
  }, 60_000);
});

describe('seedBookedSeatNumbers (Q6)', () => {
  const flights = buildSeedFlights(TODAY);
  const seatsOf = (available: number) =>
    flights.filter((f) => 120 - seedBookedSeatNumbers(f).length === available);

  it('is deterministic and only names real seats, without duplicates', () => {
    for (const flight of flights) {
      const booked = seedBookedSeatNumbers(flight);
      expect(seedBookedSeatNumbers(flight)).toEqual(booked);
      expect(new Set(booked).size).toBe(booked.length);
      for (const seat of booked) expect(seat).toMatch(/^([1-9]|1\d|20)[A-F]$/);
    }
  });

  it('books some seats on every flight and leaves most of them selectable', () => {
    for (const flight of flights) {
      const booked = seedBookedSeatNumbers(flight).length;
      expect(booked).toBeGreaterThan(0);
    }
    const typical = flights.filter((f) => seedBookedSeatNumbers(f).length <= 60);
    expect(typical.length).toBeGreaterThan(flights.length * 0.9);
  });

  it('leaves at least one almost full flight per day', () => {
    const almostFull = seatsOf(ALMOST_FULL_AVAILABLE_SEATS);
    expect(ALMOST_FULL_AVAILABLE_SEATS).toBeGreaterThan(0);
    expect(ALMOST_FULL_AVAILABLE_SEATS).toBeLessThan(6);
    const days = new Set(almostFull.map((f) => f.departureTime.toISOString().slice(0, 10)));
    expect(days.size).toBe(14);
  });

  it('spreads the BOOKED seats instead of filling whole rows', () => {
    for (const flight of flights.filter((f) => seedBookedSeatNumbers(f).length <= 60)) {
      const perRow = new Map<string, number>();
      for (const seat of seedBookedSeatNumbers(flight)) {
        const row = seat.slice(0, -1);
        perRow.set(row, (perRow.get(row) ?? 0) + 1);
      }
      const fullRows = [...perRow.values()].filter((n) => n === 6).length;
      expect(fullRows).toBeLessThanOrEqual(1);
    }
  });
});

describe('buildSeedFlights (seed plan)', () => {
  const flights = buildSeedFlights(TODAY);

  it('covers BOG, MDE, CTG and CLO in both directions', () => {
    expect(SEED_AIRPORTS).toEqual(['BOG', 'MDE', 'CTG', 'CLO']);
    const routes = new Set(flights.map((f) => `${f.origin}-${f.destination}`));
    expect(routes.size).toBe(12);
  });

  it('uses relative dates today+1 … today+14 (UTC)', () => {
    const days = new Set(flights.map((f) => f.departureTime.toISOString().slice(0, 10)));
    expect(days.size).toBe(14);
    expect([...days].sort()[0]).toBe(addDaysUtc(TODAY, 1));
    expect([...days].sort()[13]).toBe(addDaysUtc(TODAY, 14));
  });

  it('each route/day has 3–4 departures with different fares', () => {
    const groups = new Map<string, number[]>();
    for (const f of flights) {
      const key = `${f.origin}-${f.destination}-${f.departureTime.toISOString().slice(0, 10)}`;
      groups.set(key, [...(groups.get(key) ?? []), f.basePrice]);
    }
    for (const prices of groups.values()) {
      expect(prices.length).toBeGreaterThanOrEqual(3);
      expect(prices.length).toBeLessThanOrEqual(4);
      expect(new Set(prices).size).toBe(prices.length);
    }
  });

  it('includes 23:30 UTC flights', () => {
    expect(flights.some((f) => f.departureTime.toISOString().endsWith('T23:30:00.000Z'))).toBe(
      true,
    );
  });

  it('unique flight numbers, arrival after departure and positive fares', () => {
    expect(new Set(flights.map((f) => f.flightNumber)).size).toBe(flights.length);
    for (const f of flights) {
      expect(f.arrivalTime.getTime()).toBeGreaterThan(f.departureTime.getTime());
      expect(f.basePrice).toBeGreaterThan(0);
      expect(f.origin).not.toBe(f.destination);
    }
  });
});
