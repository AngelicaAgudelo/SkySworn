import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  FlightStatus,
  hashSessionId,
  MAX_PASSENGERS,
  SEAT_LOCKED,
  SEAT_RELEASED,
  SeatReleaseReason,
  SeatStatus,
  type FlightSeatMapDTO,
  type LockSeatRequest,
  type ReleaseSeatResponse,
  type SeatDTO,
  type SeatLockedPayload,
  type SeatReleasedPayload,
} from '@skysworn/shared';
import type { EnvironmentVariables } from '../common/config/env.validation';
import { SEAT_LOCK_PORT, type ActiveSeatLock, type SeatLockPort } from './ports/seat-lock.port';
import { toSeatDTO, type SeatLockView } from './seats.mapper';
import { SeatsRepository } from './seats.repository';

/** Hard cap per session and flight, whatever the client sends (spec §6). */
const MAX_SEATS_PER_SESSION = MAX_PASSENGERS;

const LOCKABLE_FLIGHT_STATUSES: ReadonlySet<FlightStatus> = new Set([
  FlightStatus.SCHEDULED,
  FlightStatus.DELAYED,
]);

@Injectable()
export class SeatsService {
  constructor(
    private readonly repository: SeatsRepository,
    @Inject(SEAT_LOCK_PORT) private readonly seatLocks: SeatLockPort,
    private readonly events: EventEmitter2,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  async getSeatMap(flightId: string): Promise<FlightSeatMapDTO> {
    const found = await this.repository.findFlightWithSeats(flightId);
    if (!found) throw new NotFoundException('Vuelo no encontrado');

    const locks = await this.lockViews(await this.seatLocks.getFlightLocks(flightId));
    const { flight, seats } = found;
    return {
      flightId: flight.id,
      flightNumber: flight.flightNumber,
      origin: flight.origin,
      destination: flight.destination,
      departureTime: flight.departureTime.toISOString(),
      basePrice: flight.basePrice,
      status: flight.status,
      extraBaggageFeeCop: this.config.get('EXTRA_BAGGAGE_FEE_COP', { infer: true }),
      seats: seats.map((seat) => toSeatDTO(seat, locks.get(seat.id))),
    };
  }

  async lock(flightId: string, seatId: string, request: LockSeatRequest): Promise<SeatDTO> {
    const found = await this.repository.findFlightSeat(flightId, seatId);
    if (!found) throw new NotFoundException('Vuelo no encontrado');
    const { flight, seat } = found;
    if (!seat) throw new NotFoundException('Asiento no encontrado');
    if (!LOCKABLE_FLIGHT_STATUSES.has(flight.status)) {
      throw new ConflictException('El vuelo no admite selección de asientos');
    }
    if (seat.status === SeatStatus.BOOKED) {
      throw new ConflictException('El asiento ya está reservado');
    }

    const maxSeats = Math.min(request.maxSeats ?? MAX_SEATS_PER_SESSION, MAX_SEATS_PER_SESSION);
    const result = await this.seatLocks.acquireLock({
      flightId,
      seatId,
      sessionId: request.sessionId,
      maxSeats,
      ttlSeconds: this.config.get('SEAT_LOCK_TTL_SECONDS', { infer: true }),
    });
    if (result.outcome === 'TAKEN') {
      throw new ConflictException('Este asiento acaba de ser seleccionado por otro pasajero');
    }
    if (result.outcome === 'LIMIT_REACHED') {
      throw new ConflictException(
        `Ya seleccionaste el máximo de ${maxSeats} asientos para este vuelo`,
      );
    }

    const view = (await this.lockViews([result.lock])).get(seatId) as SeatLockView;
    if (result.outcome === 'ACQUIRED') {
      const payload: SeatLockedPayload = {
        flightId,
        seatId,
        lockedBy: view.lockedBy,
        lockExpiresAt: view.expiresAt,
      };
      this.events.emit(SEAT_LOCKED, payload);
    }
    return toSeatDTO(seat, view);
  }

  /**
   * Redis alone decides: only `lock` creates lock keys, after checking that the seat belongs
   * to the flight, so a missing key covers unknown flights and seats too (404).
   */
  async release(flightId: string, seatId: string, sessionId: string): Promise<ReleaseSeatResponse> {
    const outcome = await this.seatLocks.releaseLock({ flightId, seatId, sessionId });
    if (outcome === 'NOT_OWNER') {
      throw new ForbiddenException('Este asiento está seleccionado por otro pasajero');
    }
    if (outcome === 'NOT_FOUND') {
      throw new NotFoundException('Este asiento ya no está seleccionado');
    }

    const payload: SeatReleasedPayload = { flightId, seatId, reason: SeatReleaseReason.MANUAL };
    this.events.emit(SEAT_RELEASED, payload);
    return { flightId, seatId, status: SeatStatus.AVAILABLE };
  }

  private async lockViews(locks: ActiveSeatLock[]): Promise<Map<string, SeatLockView>> {
    const hashes = new Map(
      await Promise.all(
        [...new Set(locks.map((l) => l.sessionId))].map(
          async (id) => [id, await hashSessionId(id)] as const,
        ),
      ),
    );
    return new Map(
      locks.map((lock) => [
        lock.seatId,
        { lockedBy: hashes.get(lock.sessionId) as string, expiresAt: lock.expiresAt },
      ]),
    );
  }
}
