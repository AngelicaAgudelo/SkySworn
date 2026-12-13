import { DataSource } from 'typeorm';
import { buildTypeOrmOptions } from '../src/common/database/typeorm.options';
import { addDaysUtc } from '../src/common/validation/calendar-date';
import { ENTITIES } from '../src/database/entities';
import { buildSeedFlights, seedDatabase, SEED_AIRPORTS } from '../src/database/seed/seed';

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

    expect(first.flightsInserted).toBeGreaterThan(0);
    expect(first.seatsInserted).toBe(first.flightsInserted * 120);
    expect(second).toEqual({ flightsInserted: 0, seatsInserted: 0 });
    expect(afterSecond).toEqual(afterFirst);
  }, 60_000);

  it('every seeded flight has 120 AVAILABLE seats; rows 1–3 are BUSINESS', async () => {
    const rows: { flight_id: string; total: number; available: number; business: number }[] =
      await db.query(`
        SELECT s.flight_id,
               COUNT(*)::int AS total,
               COUNT(*) FILTER (WHERE s.status = 'AVAILABLE')::int AS available,
               COUNT(*) FILTER (WHERE s.seat_class = 'BUSINESS')::int AS business
        FROM seats s JOIN flights f ON f.id = s.flight_id
        WHERE f.flight_number LIKE 'SK%'
        GROUP BY s.flight_id`);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row).toMatchObject({ total: 120, available: 120, business: 18 });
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
