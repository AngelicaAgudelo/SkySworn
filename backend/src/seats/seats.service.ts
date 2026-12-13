import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { hashSessionId, type FlightSeatMapDTO } from '@skysworn/shared';
import { SEAT_LOCK_PORT, type ActiveSeatLock, type SeatLockPort } from './ports/seat-lock.port';
import { toSeatDTO, type SeatLockView } from './seats.mapper';
import { SeatsRepository } from './seats.repository';

@Injectable()
export class SeatsService {
  constructor(
    private readonly repository: SeatsRepository,
    @Inject(SEAT_LOCK_PORT) private readonly seatLocks: SeatLockPort,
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
      seats: seats.map((seat) => toSeatDTO(seat, locks.get(seat.id))),
    };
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
