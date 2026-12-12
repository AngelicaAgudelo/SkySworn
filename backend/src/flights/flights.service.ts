import { Inject, Injectable } from '@nestjs/common';
import type { FlightSearchQuery, FlightSearchResponseDTO } from '@skysworn/shared';
import { SEAT_LOCK_PORT, type SeatLockPort } from '../seats/ports/seat-lock.port';
import { FlightsRepository } from './flights.repository';
import { toFlightDTO } from './flights.mapper';

@Injectable()
export class FlightsService {
  constructor(
    private readonly repository: FlightsRepository,
    @Inject(SEAT_LOCK_PORT) private readonly seatLocks: SeatLockPort,
  ) {}

  /** Búsqueda ONE_WAY (S1). `inbound` se calcula para ROUND_TRIP en S2. */
  async search(query: FlightSearchQuery): Promise<FlightSearchResponseDTO> {
    const outbound = await this.repository.findByRouteAndDay(
      query.origin,
      query.destination,
      query.departureDate,
    );
    if (outbound.length === 0) return { outbound: [], inbound: [] };

    const locks = await this.seatLocks.countActiveLocks(outbound.map((f) => f.id));
    return {
      outbound: outbound.map((f) => toFlightDTO(f, locks.get(f.id) ?? 0)),
      inbound: [],
    };
  }
}
