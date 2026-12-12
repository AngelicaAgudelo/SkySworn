import { Inject, Injectable } from '@nestjs/common';
import { TripType, type FlightSearchQuery, type FlightSearchResponseDTO } from '@skysworn/shared';
import { SEAT_LOCK_PORT, type SeatLockPort } from '../seats/ports/seat-lock.port';
import { FlightsRepository, type FlightWithSeatCounts } from './flights.repository';
import { toFlightDTO } from './flights.mapper';

@Injectable()
export class FlightsService {
  constructor(
    private readonly repository: FlightsRepository,
    @Inject(SEAT_LOCK_PORT) private readonly seatLocks: SeatLockPort,
  ) {}

  async search(query: FlightSearchQuery): Promise<FlightSearchResponseDTO> {
    const [outbound, inbound] = await Promise.all([
      this.repository.findByRouteAndDay(query.origin, query.destination, query.departureDate),
      query.tripType === TripType.ROUND_TRIP && query.returnDate
        ? this.repository.findByRouteAndDay(query.destination, query.origin, query.returnDate)
        : Promise.resolve([]),
    ]);
    const all = [...outbound, ...inbound];
    if (all.length === 0) return { outbound: [], inbound: [] };

    const locks = await this.seatLocks.countActiveLocks(all.map((f) => f.id));
    const toDTO = (f: FlightWithSeatCounts) => toFlightDTO(f, locks.get(f.id) ?? 0);
    return { outbound: outbound.map(toDTO), inbound: inbound.map(toDTO) };
  }
}
