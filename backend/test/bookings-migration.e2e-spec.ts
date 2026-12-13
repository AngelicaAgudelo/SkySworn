import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { BookingStatus, CardBrand, hashSessionId } from '@skysworn/shared';
import { Booking } from '../src/bookings/booking.entity';
import { BookingItem } from '../src/bookings/booking-item.entity';
import { SafeTypeOrmLogger } from '../src/common/database/typeorm.logger';
import { buildTypeOrmOptions } from '../src/common/database/typeorm.options';
import { addDaysUtc, todayUtc } from '../src/common/validation/calendar-date';
import { ENTITIES } from '../src/database/entities';
import type { Flight } from '../src/flights/flight.entity';
import { Seat } from '../src/seats/seat.entity';
import { deleteFlightsOnRoutes, insertFlight } from './support/flights.fixtures';

const ORIGIN = 'BKA';
const DESTINATION = 'BKB';

interface BookingRow {
  pnr_code: string;
  idempotency_key: string;
  card_brand: string;
  card_last4: string;
  seats_subtotal_cop: number;
  baggage_total_cop: number;
  total_amount_cop: number;
}

interface ItemRow {
  seat_price_cop: number;
  extra_baggage_count: number;
  baggage_fee_cop: number;
}

let pnrCounter = 0;
/** Unique and inside the PNR alphabet: `TST` + 3 base-32 characters. */
function nextPnr(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let n = pnrCounter++;
  let suffix = '';
  for (let i = 0; i < 3; i++) {
    suffix = alphabet[n % 32] + suffix;
    n = Math.floor(n / 32);
  }
  return `TST${suffix}`;
}

describe('bookings migration (integration)', () => {
  let db: DataSource;
  let flight: Flight;
  let seatIds: string[];

  async function deleteTestBookings(): Promise<void> {
    await db.query(
      `DELETE FROM bookings WHERE flight_id IN (
         SELECT id FROM flights WHERE origin = $1 OR destination = $1)`,
      [ORIGIN],
    );
  }

  beforeAll(async () => {
    // Silent logger: constraint errors are the expected outcome here.
    db = new DataSource({
      ...buildTypeOrmOptions(process.env.DATABASE_URL as string),
      entities: ENTITIES,
      logger: new SafeTypeOrmLogger(false),
    });
    await db.initialize();
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);
    flight = await insertFlight(db, {
      flightNumber: 'BK-MIG-1',
      origin: ORIGIN,
      destination: DESTINATION,
      departureTime: `${addDaysUtc(todayUtc(), 3)}T10:15:00Z`,
      seats: 6,
    });
    const seats = await db.getRepository(Seat).find({
      where: { flightId: flight.id },
      order: { rowNumber: 'ASC', columnLetter: 'ASC' },
    });
    seatIds = seats.map((s) => s.id);
  });

  afterAll(async () => {
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);
    await db.destroy();
  });

  afterEach(async () => {
    await deleteTestBookings();
  });

  const insertBooking = async (overrides: Partial<BookingRow> = {}): Promise<string> => {
    const row: BookingRow = {
      pnr_code: nextPnr(),
      idempotency_key: randomUUID(),
      card_brand: 'VISA',
      card_last4: '4242',
      seats_subtotal_cop: 200_000,
      baggage_total_cop: 120_000,
      total_amount_cop: 320_000,
      ...overrides,
    };
    const [{ id }]: { id: string }[] = await db.query(
      `INSERT INTO bookings (pnr_code, flight_id, idempotency_key, session_hash, contact_email,
         seats_subtotal_cop, baggage_total_cop, total_amount_cop, card_brand, card_last4)
       VALUES ($1, $2, $3, $4, 'ana@example.com', $5, $6, $7, $8, $9) RETURNING id`,
      [
        row.pnr_code,
        flight.id,
        row.idempotency_key,
        'a'.repeat(64),
        row.seats_subtotal_cop,
        row.baggage_total_cop,
        row.total_amount_cop,
        row.card_brand,
        row.card_last4,
      ],
    );
    return id;
  };

  const insertItem = (bookingId: string, seatId: string, overrides: Partial<ItemRow> = {}) => {
    const row: ItemRow = {
      seat_price_cop: 200_000,
      extra_baggage_count: 1,
      baggage_fee_cop: 120_000,
      ...overrides,
    };
    return db.query(
      `INSERT INTO booking_items (booking_id, seat_id, passenger_full_name, passenger_document,
         seat_price_cop, extra_baggage_count, baggage_fee_cop)
       VALUES ($1, $2, 'Ana Pérez', 'CC12345', $3, $4, $5)`,
      [bookingId, seatId, row.seat_price_cop, row.extra_baggage_count, row.baggage_fee_cop],
    );
  };

  describe('schema', () => {
    it('stores only the masked card and the hashed session (spec §2)', async () => {
      const columns: { table_name: string; column_name: string }[] = await db.query(
        `SELECT table_name, column_name FROM information_schema.columns
         WHERE table_name IN ('bookings', 'booking_items')`,
      );
      const names = (table: string) =>
        columns
          .filter((c) => c.table_name === table)
          .map((c) => c.column_name)
          .sort();
      expect(names('bookings')).toEqual(
        [
          'id',
          'pnr_code',
          'flight_id',
          'idempotency_key',
          'session_hash',
          'contact_email',
          'status',
          'seats_subtotal_cop',
          'baggage_total_cop',
          'total_amount_cop',
          'card_brand',
          'card_last4',
          'created_at',
        ].sort(),
      );
      expect(names('booking_items')).toEqual(
        [
          'id',
          'booking_id',
          'seat_id',
          'passenger_full_name',
          'passenger_document',
          'seat_price_cop',
          'extra_baggage_count',
          'baggage_fee_cop',
        ].sort(),
      );
    });

    it('indexes booking_items by booking_id', async () => {
      const rows: { indexdef: string }[] = await db.query(
        `SELECT indexdef FROM pg_indexes WHERE tablename = 'booking_items'`,
      );
      expect(rows.map((r) => r.indexdef).join('\n')).toMatch(/\(booking_id\)/);
    });

    it('a new booking is CONFIRMED with a creation time', async () => {
      const id = await insertBooking();
      const [row]: { status: string; created_at: Date }[] = await db.query(
        `SELECT status, created_at FROM bookings WHERE id = $1`,
        [id],
      );
      expect(row.status).toBe('CONFIRMED');
      expect(row.created_at).toBeInstanceOf(Date);
    });
  });

  describe('uniqueness', () => {
    it('two booking_items cannot share a seat (no double booking)', async () => {
      const first = await insertBooking();
      const second = await insertBooking();
      await insertItem(first, seatIds[0]);
      await expect(insertItem(second, seatIds[0])).rejects.toThrow(/uq_booking_items_seat_id/);
    });

    it('pnr_code is unique', async () => {
      const pnr = nextPnr();
      await insertBooking({ pnr_code: pnr });
      await expect(insertBooking({ pnr_code: pnr })).rejects.toThrow(/uq_bookings_pnr_code/);
    });

    it('idempotency_key is unique', async () => {
      const key = randomUUID();
      await insertBooking({ idempotency_key: key });
      await expect(insertBooking({ idempotency_key: key })).rejects.toThrow(
        /uq_bookings_idempotency_key/,
      );
    });
  });

  describe('checks', () => {
    it.each([
      ['extra_baggage_count = 3', { extra_baggage_count: 3 }, 'ck_booking_items_extra_baggage'],
      ['extra_baggage_count = -1', { extra_baggage_count: -1 }, 'ck_booking_items_extra_baggage'],
      ['negative seat price', { seat_price_cop: -1 }, 'ck_booking_items_amounts'],
      ['negative baggage fee', { baggage_fee_cop: -1 }, 'ck_booking_items_amounts'],
    ])('booking_items rejects %s', async (_label, overrides, constraint) => {
      const bookingId = await insertBooking();
      await expect(insertItem(bookingId, seatIds[1], overrides)).rejects.toThrow(constraint);
    });

    it.each([
      ['a non-numeric card_last4', { card_last4: '42a2' }, 'ck_bookings_card_last4'],
      ['a lowercase pnr_code', { pnr_code: 'abc234' }, 'ck_bookings_pnr_code'],
      ['an ambiguous pnr_code', { pnr_code: 'ABC10O' }, 'ck_bookings_pnr_code'],
      [
        'negative amounts',
        { seats_subtotal_cop: -10, baggage_total_cop: 10, total_amount_cop: 0 },
        'ck_bookings_amounts',
      ],
      ['a total that is not seats + baggage', { total_amount_cop: 1 }, 'ck_bookings_total'],
    ])('bookings rejects %s', async (_label, overrides, constraint) => {
      await expect(insertBooking(overrides)).rejects.toThrow(constraint);
    });

    it('card_brand only accepts the shared CardBrand values', async () => {
      await expect(insertBooking({ card_brand: 'DINERS' })).rejects.toThrow(
        /invalid input value for enum card_brand/,
      );
    });
  });

  describe('foreign keys', () => {
    it('deleting a booking deletes its items', async () => {
      const bookingId = await insertBooking();
      await insertItem(bookingId, seatIds[2]);
      await db.query(`DELETE FROM bookings WHERE id = $1`, [bookingId]);
      const [{ count }]: { count: number }[] = await db.query(
        `SELECT COUNT(*)::int AS count FROM booking_items WHERE booking_id = $1`,
        [bookingId],
      );
      expect(count).toBe(0);
    });

    it('a flight with bookings cannot be deleted', async () => {
      await insertBooking();
      await expect(db.query(`DELETE FROM flights WHERE id = $1`, [flight.id])).rejects.toThrow(
        /fk_bookings_flight/,
      );
    });

    it('booking_items only references existing seats', async () => {
      const bookingId = await insertBooking();
      await expect(insertItem(bookingId, randomUUID())).rejects.toThrow(/fk_booking_items_seat/);
    });
  });

  describe('entities (Q1)', () => {
    it('Booking and BookingItem map the migrated columns', async () => {
      const idempotencyKey = randomUUID();
      const sessionHash = await hashSessionId(randomUUID());
      const saved = await db.getRepository(Booking).save({
        pnrCode: nextPnr(),
        flightId: flight.id,
        idempotencyKey,
        sessionHash,
        contactEmail: 'ana@example.com',
        seatsSubtotalCop: 400_000,
        baggageTotalCop: 240_000,
        totalAmountCop: 640_000,
        cardBrand: CardBrand.MASTERCARD,
        cardLast4: '4444',
        items: [
          {
            seatId: seatIds[3],
            passengerFullName: 'Ana Pérez',
            passengerDocument: 'CC12345',
            seatPriceCop: 200_000,
            extraBaggageCount: 2,
            baggageFeeCop: 240_000,
          },
          {
            seatId: seatIds[4],
            passengerFullName: 'Luis Gómez',
            passengerDocument: 'PA98765',
            seatPriceCop: 200_000,
            extraBaggageCount: 0,
            baggageFeeCop: 0,
          },
        ],
      });

      const found = await db.getRepository(Booking).findOneOrFail({
        where: { idempotencyKey },
        relations: { items: true },
        order: { items: { passengerFullName: 'ASC' } },
      });
      expect(found).toMatchObject({
        id: saved.id,
        status: BookingStatus.CONFIRMED,
        sessionHash,
        seatsSubtotalCop: 400_000,
        baggageTotalCop: 240_000,
        totalAmountCop: 640_000,
        cardBrand: CardBrand.MASTERCARD,
        cardLast4: '4444',
      });
      expect(found.createdAt).toBeInstanceOf(Date);
      expect(found.items.map((i) => [i.seatId, i.extraBaggageCount, i.baggageFeeCop])).toEqual([
        [seatIds[3], 2, 240_000],
        [seatIds[4], 0, 0],
      ]);
      expect(await db.getRepository(BookingItem).countBy({ bookingId: saved.id })).toBe(2);
    });
  });

  describe('down', () => {
    const exists = async (relation: string): Promise<boolean> => {
      const [{ found }]: { found: string | null }[] = await db.query(
        `SELECT to_regclass($1)::text AS found`,
        [relation],
      );
      return found !== null;
    };
    const typeCount = async (): Promise<number> => {
      const [{ count }]: { count: number }[] = await db.query(
        `SELECT COUNT(*)::int AS count FROM pg_type WHERE typname IN ('card_brand', 'booking_status')`,
      );
      return count;
    };

    it('reverts cleanly and applies again', async () => {
      try {
        await db.undoLastMigration();
        expect(await exists('public.bookings')).toBe(false);
        expect(await exists('public.booking_items')).toBe(false);
        expect(await typeCount()).toBe(0);
        expect(await exists('public.seats')).toBe(true);
      } finally {
        // The rest of the e2e suite needs the full schema.
        await db.runMigrations({ transaction: 'all' });
      }
      expect(await exists('public.bookings')).toBe(true);
      expect(await exists('public.booking_items')).toBe(true);
      expect(await typeCount()).toBe(2);
    });
  });
});
