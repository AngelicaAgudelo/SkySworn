import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  In,
  QueryFailedError,
  type DataSource,
  type EntityManager,
  type FindOptionsWhere,
} from 'typeorm';
import { SeatStatus, type BookingConfirmationDTO } from '@skysworn/shared';
import { Flight } from '../../flights/flight.entity';
import { Seat } from '../../seats/seat.entity';
import { PnrCollisionError, SeatNotFoundError, SeatsAlreadyBookedError } from '../booking.errors';
import { Booking } from '../booking.entity';
import { BookingItem } from '../booking-item.entity';
import type {
  BookableFlightSeats,
  BookingsRepositoryPort,
  NewBooking,
} from '../ports/bookings-repository.port';

const PNR_UNIQUE_CONSTRAINT = 'uq_bookings_pnr_code';

const byCabinOrder = (a: Seat, b: Seat) =>
  a.rowNumber - b.rowNumber || a.columnLetter.localeCompare(b.columnLetter);

function isPnrCollision(error: unknown): boolean {
  if (!(error instanceof QueryFailedError)) return false;
  return (error.driverError as { constraint?: string }).constraint === PNR_UNIQUE_CONSTRAINT;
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
      flight: { id: flight.id, basePrice: flight.basePrice },
      seats: seats.map(({ id, seatNumber, seatClass, priceModifier }) => ({
        id,
        seatNumber,
        seatClass,
        priceModifier,
      })),
    };
  }

  confirm(booking: NewBooking): Promise<BookingConfirmationDTO> {
    const { items, ...header } = booking;
    const seatIds = items.map((item) => item.seatId);

    return this.dataSource.transaction(async (manager) => {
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

      const booked = seats.filter((seat) => seat.status === SeatStatus.BOOKED).sort(byCabinOrder);
      if (booked.length > 0) {
        throw new SeatsAlreadyBookedError(booked.map((seat) => seat.seatNumber));
      }

      const bookingId = await this.insertBooking(manager, header);
      await manager.insert(
        BookingItem,
        items.map((item) => ({ ...item, bookingId })),
      );
      // X9: an update query does not bump @VersionColumn by itself.
      await manager
        .createQueryBuilder()
        .update(Seat)
        .set({ status: SeatStatus.BOOKED, version: () => 'version + 1' })
        .where('id IN (:...seatIds)', { seatIds })
        .execute();

      return this.findConfirmation(manager, { id: bookingId }) as Promise<BookingConfirmationDTO>;
    });
  }

  findByPnr(pnrCode: string, sessionHash: string): Promise<BookingConfirmationDTO | null> {
    return this.findConfirmation(this.dataSource.manager, { pnrCode, sessionHash });
  }

  private async insertBooking(
    manager: EntityManager,
    header: Omit<NewBooking, 'items'>,
  ): Promise<string> {
    try {
      const result = await manager.insert(Booking, header);
      return (result.identifiers[0] as { id: string }).id;
    } catch (error) {
      if (isPnrCollision(error)) throw new PnrCollisionError();
      throw error;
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
