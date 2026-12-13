import type { DataSource, EntityManager } from 'typeorm';
import { FlightStatus, SeatClass, SeatStatus } from '@skysworn/shared';
import { addDaysUtc } from '../../common/validation/calendar-date';
import { Flight } from '../../flights/flight.entity';

export const SEED_AIRPORTS = ['BOG', 'MDE', 'CTG', 'CLO'] as const;
export const SEED_DAYS = 14;

/** Seeded in both directions; duration in minutes, base fare in COP. */
const ROUTES: { a: string; b: string; minutes: number; fare: number }[] = [
  { a: 'BOG', b: 'MDE', minutes: 55, fare: 230_000 },
  { a: 'BOG', b: 'CTG', minutes: 90, fare: 320_000 },
  { a: 'BOG', b: 'CLO', minutes: 65, fare: 250_000 },
  { a: 'MDE', b: 'CTG', minutes: 75, fare: 280_000 },
  { a: 'MDE', b: 'CLO', minutes: 60, fare: 240_000 },
  { a: 'CTG', b: 'CLO', minutes: 100, fare: 350_000 },
];

/**
 * UTC departures (Colombia = UTC−5); 23:30Z covers the late-night UTC edge case.
 * `booked` is the base number of BOOKED seats (Q6): busier at the evening peak.
 */
const SLOTS: { time: string; factor: number; booked: number }[] = [
  { time: '10:15', factor: 0.85, booked: 18 },
  { time: '15:30', factor: 1, booked: 30 },
  { time: '19:45', factor: 1.2, booked: 42 },
  { time: '23:30', factor: 0.95, booked: 12 },
];

/** BOG → MDE at 19:45 is almost full every day, to demo a flight with fewer seats than passengers. */
const ALMOST_FULL = { routeIndex: 0, time: '19:45' };
export const ALMOST_FULL_AVAILABLE_SEATS = 4;

const ROWS = 20;
const COLUMNS = ['A', 'B', 'C', 'D', 'E', 'F'];
const BUSINESS_ROWS = 3;
const BUSINESS_PRICE_MODIFIER = 1.8;

export interface SeedFlight {
  flightNumber: string;
  origin: string;
  destination: string;
  departureTime: Date;
  arrivalTime: Date;
  basePrice: number;
  /** How many of its seats the seed marks BOOKED. */
  bookedSeats: number;
}

/** The flight number embeds the date (`SK{route}{slot}-{MMDD}`) so it stays unique and the seed idempotent. */
export function buildSeedFlights(today: string): SeedFlight[] {
  const directed = ROUTES.flatMap((r) => [
    { origin: r.a, destination: r.b, minutes: r.minutes, fare: r.fare },
    { origin: r.b, destination: r.a, minutes: r.minutes, fare: r.fare },
  ]);

  const flights: SeedFlight[] = [];
  for (let offset = 1; offset <= SEED_DAYS; offset += 1) {
    const day = addDaysUtc(today, offset);
    const dayFactor = 1 + (offset % 3) * 0.05;
    directed.forEach((route, routeIndex) => {
      const slots = routeIndex % 2 === 0 ? SLOTS : SLOTS.filter((s) => s.time !== '15:30');
      for (const slot of slots) {
        const departureTime = new Date(`${day}T${slot.time}:00Z`);
        const slotNumber = SLOTS.indexOf(slot) + 1;
        const almostFull = routeIndex === ALMOST_FULL.routeIndex && slot.time === ALMOST_FULL.time;
        flights.push({
          flightNumber: `SK${String(routeIndex + 1).padStart(2, '0')}${slotNumber}-${day.slice(5, 7)}${day.slice(8, 10)}`,
          origin: route.origin,
          destination: route.destination,
          departureTime,
          arrivalTime: new Date(departureTime.getTime() + route.minutes * 60_000),
          basePrice: Math.round((route.fare * slot.factor * dayFactor) / 1_000) * 1_000,
          bookedSeats: almostFull
            ? ROWS * COLUMNS.length - ALMOST_FULL_AVAILABLE_SEATS
            : slot.booked + (offset % 3) * 6,
        });
      }
    });
  }
  return flights;
}

/**
 * FNV-1a plus the MurmurHash3 finalizer: a stable, dependency-free hash. Without the
 * finalizer, seats that differ only in their last character rank together and whole
 * rows end up BOOKED.
 */
function scatterHash(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  return hash >>> 0;
}

/** Deterministic: the same flight always books the same seats, spread over every row. */
export function seedBookedSeatNumbers(flight: SeedFlight): string[] {
  const seats = Array.from({ length: ROWS }, (_, r) => COLUMNS.map((c) => `${r + 1}${c}`)).flat();
  return seats
    .map((seat) => ({ seat, rank: scatterHash(`${flight.flightNumber}:${seat}`) }))
    .sort((a, b) => a.rank - b.rank || a.seat.localeCompare(b.seat))
    .slice(0, flight.bookedSeats)
    .map(({ seat }) => seat);
}

function chunk<T>(items: T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, i * size + size),
  );
}

async function insertFlights(manager: EntityManager, flights: SeedFlight[]): Promise<number> {
  let inserted = 0;
  for (const part of chunk(flights, 200)) {
    const result = await manager
      .createQueryBuilder()
      .insert()
      .into(Flight)
      .values(
        part.map((f) => ({
          flightNumber: f.flightNumber,
          origin: f.origin,
          destination: f.destination,
          departureTime: f.departureTime,
          arrivalTime: f.arrivalTime,
          basePrice: f.basePrice,
          status: FlightStatus.SCHEDULED,
        })),
      )
      .orIgnore()
      .returning(['id'])
      .execute();
    inserted += (result.raw as unknown[]).length;
  }
  return inserted;
}

/**
 * One set-based statement (flights × rows × columns): inserting ~70,000 rows one by one
 * through the QueryBuilder takes tens of seconds. Static SQL; every value is a parameter.
 */
const INSERT_SEAT_MAP = `
  WITH inserted AS (
    INSERT INTO seats (flight_id, seat_number, row_number, column_letter, seat_class, price_modifier, status)
    SELECT f.id,
           r.n::text || c.letter,
           r.n,
           c.letter,
           (CASE WHEN r.n <= $3 THEN $4 ELSE $5 END)::seat_class,
           CASE WHEN r.n <= $3 THEN $6::numeric ELSE 1 END,
           'AVAILABLE'::seat_status
    FROM flights f
    CROSS JOIN generate_series(1, $1::int) AS r(n)
    CROSS JOIN unnest($2::text[]) AS c(letter)
    WHERE f.flight_number = ANY($7::text[])
    ON CONFLICT ON CONSTRAINT uq_seats_flight_seat_number DO NOTHING
    RETURNING 1
  )
  SELECT COUNT(*)::int AS count FROM inserted`;

async function insertSeatMaps(manager: EntityManager, flightNumbers: string[]): Promise<number> {
  const [{ count }]: { count: number }[] = await manager.query(INSERT_SEAT_MAP, [
    ROWS,
    COLUMNS,
    BUSINESS_ROWS,
    SeatClass.BUSINESS,
    SeatClass.ECONOMY,
    BUSINESS_PRICE_MODIFIER,
    flightNumbers,
  ]);
  return count;
}

/**
 * Only AVAILABLE seats change, so a second run books nothing, and flights seeded before
 * the pattern existed converge to it.
 */
const BOOK_SEATS = `
  WITH booked AS (
    UPDATE seats s SET status = $3::seat_status, version = s.version + 1
    FROM unnest($1::text[], $2::text[]) AS b(flight_number, seat_number)
    JOIN flights f ON f.flight_number = b.flight_number
    WHERE s.flight_id = f.id AND s.seat_number = b.seat_number AND s.status = $4::seat_status
    RETURNING 1
  )
  SELECT COUNT(*)::int AS count FROM booked`;

async function bookSeedSeats(manager: EntityManager, flights: SeedFlight[]): Promise<number> {
  const pairs = flights.flatMap((f) =>
    seedBookedSeatNumbers(f).map((seat) => [f.flightNumber, seat] as const),
  );
  const [{ count }]: { count: number }[] = await manager.query(BOOK_SEATS, [
    pairs.map(([flightNumber]) => flightNumber),
    pairs.map(([, seat]) => seat),
    SeatStatus.BOOKED,
    SeatStatus.AVAILABLE,
  ]);
  return count;
}

export interface SeedResult {
  flightsInserted: number;
  seatsInserted: number;
  seatsBooked: number;
}

export async function seedDatabase(
  dataSource: DataSource,
  { today }: { today: string },
): Promise<SeedResult> {
  const plan = buildSeedFlights(today);
  return dataSource.transaction(async (manager) => {
    const flightsInserted = await insertFlights(manager, plan);
    const seatsInserted = await insertSeatMaps(
      manager,
      plan.map((f) => f.flightNumber),
    );
    const seatsBooked = await bookSeedSeats(manager, plan);
    return { flightsInserted, seatsInserted, seatsBooked };
  });
}
