import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  FLIGHT_STATUS_CHANGED,
  TripType,
  type FlightDTO,
  type FlightSearchQuery,
  type FlightSearchResponseDTO,
  type FlightStatus,
  type FlightStatusChangedPayload,
} from '@skysworn/shared';
import { SEAT_LOCK_PORT, type SeatLockPort } from '../seats/ports/seat-lock.port';
import { FlightsRepository, type FlightWithSeatCounts } from './flights.repository';
import { toFlightDTO } from './flights.mapper';

@Injectable()
export class FlightsService {
  constructor(
    private readonly repository: FlightsRepository,
    @Inject(SEAT_LOCK_PORT) private readonly seatLocks: SeatLockPort,
    private readonly events: EventEmitter2,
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

  async updateStatus(id: string, status: FlightStatus): Promise<FlightDTO> {
    const flight = await this.repository.updateStatus(id, status);
    if (!flight) throw new NotFoundException('Vuelo no encontrado');

    const payload: FlightStatusChangedPayload = {
      flightId: flight.id,
      status: flight.status,
      updatedAt: flight.updatedAt.toISOString(),
    };
    this.events.emit(FLIGHT_STATUS_CHANGED, payload);

    const locks = await this.seatLocks.countActiveLocks([flight.id]);
    return toFlightDTO(flight, locks.get(flight.id) ?? 0);
  }
}
