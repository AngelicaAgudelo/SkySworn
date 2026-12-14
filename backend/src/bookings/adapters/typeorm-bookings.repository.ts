import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  In,
  QueryFailedError,
  type DataSource,
  type EntityManager,
  type FindOptionsWhere,
} from 'typeorm';
import { FlightStatus, SeatStatus, type BookingConfirmationDTO } from '@skysworn/shared';
import { Flight } from '../../flights/flight.entity';
import { Seat } from '../../seats/seat.entity';
import {
  FlightNotBookableError,
  IdempotencyKeyCollisionError,
  IdempotencyKeyConflictError,
  PnrCollisionError,
  SeatNotFoundError,
  SeatsAlreadyBookedError,
} from '../booking.errors';
import { Booking } from '../booking.entity';
import { BookingItem } from '../booking-item.entity';
import type {
  BookableFlightSeats,
  BookingsRepositoryPort,
  ConfirmBookingResult,
  NewBooking,
  NewBookingItem,
  StoredBooking,
} from '../ports/bookings-repository.port';

const PNR_UNIQUE_CONSTRAINT = 'uq_bookings_pnr_code';
const IDEMPOTENCY_UNIQUE_CONSTRAINT = 'uq_bookings_idempotency_key';
const SEAT_UNIQUE_CONSTRAINT = 'uq_booking_items_seat_id';

/** Q3: only when no seat of the flight is left out of BOOKED; temporary locks do not count. */
const SELL_OUT_SQL = `
  UPDATE flights SET status = $2, updated_at = now()
  WHERE id = $1
    AND NOT EXISTS (SELECT 1 FROM seats WHERE flight_id = $1 AND status <> $3)
  RETURNING updated_at AS "updatedAt"`;

const byCabinOrder = (a: Seat, b: Seat) =>
  a.rowNumber - b.rowNumber || a.columnLetter.localeCompare(b.columnLetter);

function pgDriverError(error: unknown): { constraint?: string; detail?: string } | undefined {
  if (!(error instanceof QueryFailedError)) return undefined;
  return error.driverError as { constraint?: string; detail?: string } | undefined;
}

function isBookableFlightStatus(status: FlightStatus): boolean {
  return status !== FlightStatus.CANCELLED && status !== FlightStatus.SOLD_OUT;
}

function toConfirmationDTO(booking: Booking): BookingConfirmationDTO {
  const flight = booking.flight as Flight;
  const items = [...booking.items].sort((a, b) => byCabinOrder(a.seat as Seat, b.seat as Seat));
  return {
    id: booking.id,
    pnrCode: booking.pnrCode,
    status: booking.status,
    flight: {
      flightId: flight.id,
      flightNumber: flight.flightNumber,
      origin: flight.origin,
      destination: flight.destination,
      departureTime: flight.departureTime.toISOString(),
      arrivalTime: flight.arrivalTime.toISOString(),
    },
    // The document number stays in the database (A3).
    items: items.map((item) => {
      const seat = item.seat as Seat;
      return {
        seatId: item.seatId,
        seatNumber: seat.seatNumber,
        seatClass: seat.seatClass,
        passengerFullName: item.passengerFullName,
        seatPriceCop: item.seatPriceCop,
        extraBaggageCount: item.extraBaggageCount,
        baggageFeeCop: item.baggageFeeCop,
      };
    }),
    seatsSubtotalCop: booking.seatsSubtotalCop,
    baggageTotalCop: booking.baggageTotalCop,
    totalAmountCop: booking.totalAmountCop,
    cardBrand: booking.cardBrand,
    cardLast4: booking.cardLast4,
    createdAt: booking.createdAt.toISOString(),
  };
}

/** Q1: TypeORM in place of the spec's Prisma, with the same transaction. */
@Injectable()
export class TypeormBookingsRepository implements BookingsRepositoryPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  findByIdempotencyKey(idempotencyKey: string): Promise<StoredBooking | null> {
    return this.findStoredByIdempotencyKey(this.dataSource.manager, idempotencyKey);
  }

  async findBookableSeats(
    flightId: string,
    seatIds: readonly string[],
  ): Promise<BookableFlightSeats | null> {
    const flight = await this.dataSource.getRepository(Flight).findOneBy({ id: flightId });
    if (!flight) return null;
    const seats = await this.dataSource.getRepository(Seat).find({
      where: { id: In([...seatIds]), flightId },
      order: { rowNumber: 'ASC', columnLetter: 'ASC' },
    });
    return {
      flight: { id: flight.id, basePrice: flight.basePrice, status: flight.status },
      seats: seats.map(({ id, seatNumber, seatClass, priceModifier }) => ({
        id,
        seatNumber,
        seatClass,
        priceModifier,
      })),
    };
  }

  confirm(booking: NewBooking): Promise<ConfirmBookingResult> {
    const { items, ...header } = booking;
    const seatIds = items.map((item) => item.seatId);

    return this.dataSource.transaction(async (manager) => {
      // Always lock flight before seats to keep a single lock order and prevent deadlocks.
      const flight = await manager
        .getRepository(Flight)
        .createQueryBuilder('flight')
        .setLock('pessimistic_write')
        .where('flight.id = :flightId', { flightId: booking.flightId })
        .getOne();
      if (!flight) throw new NotFoundException('Vuelo no encontrado');

      // Ordered by id so two purchases never wait on each other in opposite order (spec §3).
      const seats = await manager
        .getRepository(Seat)
        .createQueryBuilder('seat')
        .setLock('pessimistic_write')
        .where('seat.id IN (:...seatIds)', { seatIds })
        .andWhere('seat.flightId = :flightId', { flightId: booking.flightId })
        .orderBy('seat.id', 'ASC')
        .getMany();
      // X6: a seat of another flight is missing here, as if it did not exist.
      if (seats.length !== new Set(seatIds).size) throw new SeatNotFoundError();

      const existing = await this.findStoredByIdempotencyKey(manager, booking.idempotencyKey);
      if (existing) {
        if (existing.sessionHash !== booking.sessionHash) throw new IdempotencyKeyConflictError();
        return { booking: existing.booking, created: false, soldOutAt: null };
      }

      if (!isBookableFlightStatus(flight.status)) throw new FlightNotBookableError();

      const booked = seats.filter((seat) => seat.status === SeatStatus.BOOKED).sort(byCabinOrder);
      if (booked.length > 0) {
        throw new SeatsAlreadyBookedError(booked.map((seat) => seat.seatNumber));
      }

      const bookingId = await this.insertBooking(manager, header);
      await this.insertItems(manager, bookingId, items, seats);
      // X9: an update query does not bump @VersionColumn by itself.
      await manager
        .createQueryBuilder()
        .update(Seat)
        .set({ status: SeatStatus.BOOKED, version: () => 'version + 1' })
        .where('id IN (:...seatIds)', { seatIds })
        .execute();
      const soldOutAt = await this.sellOutIfFull(manager, booking.flightId);

      const confirmation = (await this.findConfirmation(manager, {
        id: bookingId,
      })) as BookingConfirmationDTO;
      return { booking: confirmation, created: true, soldOutAt };
    });
  }

  /** Runs inside the purchase transaction, with the flight row already locked. */
  private async sellOutIfFull(manager: EntityManager, flightId: string): Promise<string | null> {
    // A raw UPDATE … RETURNING resolves to [rows, affectedCount] on PostgreSQL.
    const [rows] = (await manager.query(SELL_OUT_SQL, [
      flightId,
      FlightStatus.SOLD_OUT,
      SeatStatus.BOOKED,
    ])) as [Array<{ updatedAt: Date }>, number];
    return rows.length > 0 ? rows[0].updatedAt.toISOString() : null;
  }

  findByPnr(pnrCode: string, sessionHash: string): Promise<BookingConfirmationDTO | null> {
    return this.findConfirmation(this.dataSource.manager, { pnrCode, sessionHash });
  }

  private async findStoredByIdempotencyKey(
    manager: EntityManager,
    idempotencyKey: string,
  ): Promise<StoredBooking | null> {
    const booking = await manager.getRepository(Booking).findOne({
      where: { idempotencyKey },
      relations: { flight: true, items: { seat: true } },
    });
    return booking
      ? { booking: toConfirmationDTO(booking), sessionHash: booking.sessionHash }
      : null;
  }

  private async insertBooking(
    manager: EntityManager,
    header: Omit<NewBooking, 'items'>,
  ): Promise<string> {
    try {
      const result = await manager.insert(Booking, header);
      return (result.identifiers[0] as { id: string }).id;
    } catch (error) {
      const constraint = pgDriverError(error)?.constraint;
      if (constraint === PNR_UNIQUE_CONSTRAINT) throw new PnrCollisionError();
      if (constraint === IDEMPOTENCY_UNIQUE_CONSTRAINT) throw new IdempotencyKeyCollisionError();
      throw error;
    }
  }

  private async insertItems(
    manager: EntityManager,
    bookingId: string,
    items: readonly NewBookingItem[],
    seats: readonly Seat[],
  ): Promise<void> {
    try {
      await manager.insert(
        BookingItem,
        items.map((item) => ({ ...item, bookingId })),
      );
    } catch (error) {
      const pg = pgDriverError(error);
      if (pg?.constraint !== SEAT_UNIQUE_CONSTRAINT) throw error;
      const ordered = [...seats].sort(byCabinOrder);
      const matched = ordered.filter((seat) => pg.detail?.includes(seat.id));
      const conflicting = matched.length > 0 ? matched : ordered;
      throw new SeatsAlreadyBookedError(conflicting.map((seat) => seat.seatNumber));
    }
  }

  private async findConfirmation(
    manager: EntityManager,
    where: FindOptionsWhere<Booking>,
  ): Promise<BookingConfirmationDTO | null> {
    const booking = await manager.getRepository(Booking).findOne({
      where,
      relations: { flight: true, items: { seat: true } },
    });
    return booking ? toConfirmationDTO(booking) : null;
  }
}
