import type { DataSource, EntityManager } from 'typeorm';
import { FlightStatus } from '@skysworn/shared';
import { addDaysUtc } from '../../common/validation/calendar-date';
import { Flight } from '../../flights/flight.entity';
import { SeatClass } from '../../seats/seat.entity';

export const SEED_AIRPORTS = ['BOG', 'MDE', 'CTG', 'CLO'] as const;
export const SEED_DAYS = 14;

/** Rutas base (se siembran en ambos sentidos): duración en minutos y tarifa base en COP. */
const ROUTES: { a: string; b: string; minutes: number; fare: number }[] = [
  { a: 'BOG', b: 'MDE', minutes: 55, fare: 230_000 },
  { a: 'BOG', b: 'CTG', minutes: 90, fare: 320_000 },
  { a: 'BOG', b: 'CLO', minutes: 65, fare: 250_000 },
  { a: 'MDE', b: 'CTG', minutes: 75, fare: 280_000 },
  { a: 'MDE', b: 'CLO', minutes: 60, fare: 240_000 },
  { a: 'CTG', b: 'CLO', minutes: 100, fare: 350_000 },
];

/**
 * Horarios en UTC (hora de Colombia = UTC−5). El de 23:30Z (18:30 local) cubre el caso
 * borde de vuelos nocturnos UTC; cada horario tiene un factor de tarifa distinto.
 */
const SLOTS: { time: string; factor: number }[] = [
  { time: '10:15', factor: 0.85 },
  { time: '15:30', factor: 1 },
  { time: '19:45', factor: 1.2 },
  { time: '23:30', factor: 0.95 },
];

/** Mapa base A3: 20 filas × 6 columnas; filas 1–3 BUSINESS. */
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
}

/**
 * Plan determinista del seed para `today` (UTC): días hoy+1 … hoy+14, 12 rutas,
 * 4 horarios en rutas pares y 3 en impares. El número de vuelo incluye la fecha
 * (`SK{ruta}{horario}-{MMDD}`) para que sea único y la siembra sea idempotente.
 */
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
        flights.push({
          flightNumber: `SK${String(routeIndex + 1).padStart(2, '0')}${slotNumber}-${day.slice(5, 7)}${day.slice(8, 10)}`,
          origin: route.origin,
          destination: route.destination,
          departureTime,
          arrivalTime: new Date(departureTime.getTime() + route.minutes * 60_000),
          basePrice: Math.round((route.fare * slot.factor * dayFactor) / 1_000) * 1_000,
        });
      }
    });
  }
  return flights;
}

function chunk<T>(items: T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, i * size + size),
  );
}

async function insertFlights(manager: EntityManager, flights: SeedFlight[]): Promise<number> {
  let inserted = 0;
  for (const part of chunk(flights, 200)) {
    // INSERT … ON CONFLICT DO NOTHING RETURNING id: parametrizado y solo cuenta filas nuevas.
    const result = await manager
      .createQueryBuilder()
      .insert()
      .into(Flight)
      .values(part.map((f) => ({ ...f, status: FlightStatus.SCHEDULED })))
      .orIgnore()
      .returning(['id'])
      .execute();
    inserted += (result.raw as unknown[]).length;
  }
  return inserted;
}

/**
 * Mapa base de asientos para los vuelos indicados en UNA sentencia basada en conjuntos
 * (vuelos × filas × columnas). Generarlo fila a fila con el QueryBuilder (~70 000 filas)
 * tarda decenas de segundos. Es SQL estático: todos los valores viajan como parámetros
 * ($1…$6), sin concatenación.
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

export interface SeedResult {
  flightsInserted: number;
  seatsInserted: number;
}

/** Siembra idempotente: re-ejecutarla el mismo día no crea ni modifica filas. */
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
    return { flightsInserted, seatsInserted };
  });
}
