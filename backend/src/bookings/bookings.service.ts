import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  FLIGHT_STATUS_CHANGED,
  FlightStatus,
  hashSessionId,
  SEAT_BOOKED,
  seatPrice,
  type BookingConfirmationDTO,
  type FlightStatusChangedPayload,
  type SeatBookedPayload,
} from '@skysworn/shared';
import type { EnvironmentVariables } from '../common/config/env.validation';
import { SEAT_LOCK_PORT, type SeatLockPort } from '../seats/ports/seat-lock.port';
import {
  FlightNotBookableError,
  IdempotencyKeyCollisionError,
  IdempotencyKeyConflictError,
  PnrCollisionError,
  PnrExhaustedError,
  SeatNotFoundError,
  SeatsNotHeldError,
} from './booking.errors';
import type { CreateBookingDto } from './dto/create-booking.dto';
import { cardSummary } from './payment.validator';
import { generatePnr } from './pnr.generator';
import {
  BOOKINGS_REPOSITORY,
  type BookingsRepositoryPort,
  type ConfirmBookingResult,
  type NewBooking,
} from './ports/bookings-repository.port';

/** Spec §3: a PNR that collides is drawn again, up to 5 times in all. */
export const PNR_MAX_ATTEMPTS = 5;

export type CreateBookingResult = Pick<ConfirmBookingResult, 'booking' | 'created'>;

@Injectable()
export class BookingsService {
  private readonly logger = new Logger(BookingsService.name);

  constructor(
    @Inject(BOOKINGS_REPOSITORY) private readonly repository: BookingsRepositoryPort,
    @Inject(SEAT_LOCK_PORT) private readonly seatLocks: SeatLockPort,
    private readonly config: ConfigService<EnvironmentVariables, true>,
    private readonly events: EventEmitter2,
  ) {}

  /**
   * Q2 steps 1 to 4: idempotency lookup → flight & seats exist and flight is bookable →
   * the session holds every Redis lock → one transaction → locks released and events emitted
   * only when created.
   */
  async create(
    request: CreateBookingDto,
    sessionId: string,
    idempotencyKey: string,
  ): Promise<CreateBookingResult> {
    const sessionHash = await hashSessionId(sessionId);
    const existing = await this.repository.findByIdempotencyKey(idempotencyKey);
    if (existing) {
      if (existing.sessionHash !== sessionHash) throw new IdempotencyKeyConflictError();
      return { booking: existing.booking, created: false };
    }

    const { flightId, passengers } = request;
    const seatIds = passengers.map((passenger) => passenger.seatId);

    const found = await this.repository.findBookableSeats(flightId, seatIds);
    if (!found) throw new NotFoundException('Vuelo no encontrado');
    if (found.seats.length !== seatIds.length) throw new SeatNotFoundError();
    if (
      found.flight.status === FlightStatus.CANCELLED ||
      found.flight.status === FlightStatus.SOLD_OUT
    ) {
      throw new FlightNotBookableError();
    }

    const lost = new Set(await this.seatLocks.verifyOwnership(flightId, sessionId, seatIds));
    if (lost.size > 0) {
      throw new SeatsNotHeldError(
        found.seats.filter((seat) => lost.has(seat.id)).map((seat) => seat.seatNumber),
      );
    }

    // Spec §3: the server prices every booking; each seat is rounded to pesos before adding.
    const fee = this.config.get('EXTRA_BAGGAGE_FEE_COP', { infer: true });
    const seats = new Map(found.seats.map((seat) => [seat.id, seat]));
    const items = passengers.map((passenger) => {
      const seat = seats.get(passenger.seatId) as (typeof found.seats)[number];
      return {
        seatId: passenger.seatId,
        passengerFullName: passenger.fullName,
        passengerDocument: passenger.documentNumber,
        seatPriceCop: seatPrice(found.flight.basePrice, seat.priceModifier),
        extraBaggageCount: passenger.extraBaggageCount,
        baggageFeeCop: passenger.extraBaggageCount * fee,
      };
    });
    const seatsSubtotalCop = items.reduce((sum, item) => sum + item.seatPriceCop, 0);
    const baggageTotalCop = items.reduce((sum, item) => sum + item.baggageFeeCop, 0);

    const result = await this.confirmWithUniquePnr({
      flightId,
      idempotencyKey,
      sessionHash,
      contactEmail: request.contactEmail,
      seatsSubtotalCop,
      baggageTotalCop,
      totalAmountCop: seatsSubtotalCop + baggageTotalCop,
      ...cardSummary(request.payment.cardNumber),
      items,
    });

    if (!result.created) return { booking: result.booking, created: false };

    await this.releaseLocksAfterCommit(flightId, sessionId, seatIds, result.booking.pnrCode);
    this.announce(flightId, seatIds, result.soldOutAt);
    return { booking: result.booking, created: true };
  }

  /** The same 404 for an unknown PNR and for one of another session (spec §6). */
  async findByPnr(pnrCode: string, sessionId: string): Promise<BookingConfirmationDTO> {
    const booking = await this.repository.findByPnr(pnrCode, await hashSessionId(sessionId));
    if (!booking) throw new NotFoundException('Reserva no encontrada');
    return booking;
  }

  /**
   * A5 and K7: after the cleanup, whether it worked or not, the seats turn BOOKED for every
   * client first; a sold-out flight is announced after them.
   */
  private announce(flightId: string, seatIds: string[], soldOutAt: string | null): void {
    const booked: SeatBookedPayload = { flightId, seatIds };
    this.events.emit(SEAT_BOOKED, booked);
    if (!soldOutAt) return;
    const soldOut: FlightStatusChangedPayload = {
      flightId,
      status: FlightStatus.SOLD_OUT,
      updatedAt: soldOutAt,
    };
    this.events.emit(FLIGHT_STATUS_CHANGED, soldOut);
  }

  /** X4: a collision aborts the whole transaction, so each attempt runs it again. */
  private async confirmWithUniquePnr(
    booking: Omit<NewBooking, 'pnrCode'>,
  ): Promise<ConfirmBookingResult> {
    for (let attempt = 1; attempt <= PNR_MAX_ATTEMPTS; attempt += 1) {
      try {
        return await this.repository.confirm({ ...booking, pnrCode: generatePnr() });
      } catch (error) {
        if (error instanceof IdempotencyKeyCollisionError) {
          const existing = await this.repository.findByIdempotencyKey(booking.idempotencyKey);
          if (existing) {
            if (existing.sessionHash !== booking.sessionHash) {
              throw new IdempotencyKeyConflictError();
            }
            return { booking: existing.booking, created: false, soldOutAt: null };
          }
          throw error;
        }
        if (!(error instanceof PnrCollisionError)) throw error;
      }
    }
    throw new PnrExhaustedError(PNR_MAX_ATTEMPTS);
  }

  /** Spec §3: the purchase stands even if Redis fails now; the lock TTL cleans up later. */
  private async releaseLocksAfterCommit(
    flightId: string,
    sessionId: string,
    seatIds: string[],
    pnrCode: string,
  ): Promise<void> {
    try {
      await this.seatLocks.releaseBookedLocks(flightId, sessionId, seatIds);
    } catch {
      this.logger.warn(
        `Booking ${pnrCode}: releasing ${seatIds.length} lock(s) on flight ${flightId} failed; they will expire by TTL`,
      );
    }
  }
}
