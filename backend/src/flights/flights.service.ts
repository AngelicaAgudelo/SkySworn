import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  DEFAULT_PASSENGERS,
  computeOccupancyMetrics,
  FLIGHT_STATUS_CHANGED,
  SeatStatus,
  TripType,
  type DashboardSeatStateDTO,
  type FlightDTO,
  type FlightOccupancyMetricsDTO,
  type FlightSearchQuery,
  type FlightSearchResponseDTO,
  type FlightStatus,
  type FlightStatusChangedPayload,
} from '@skysworn/shared';
import { SEAT_LOCK_PORT, type SeatLockPort } from '../seats/ports/seat-lock.port';
import {
  FlightsRepository,
  type FlightWithSeatCounts,
  type InventorySeat,
} from './flights.repository';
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
    const passengers = query.passengers ?? DEFAULT_PASSENGERS;
    // Q16: flights without room for every passenger are left out instead of flagged.
    const withRoom = (flights: FlightWithSeatCounts[]) =>
      flights
        .map((f) => toFlightDTO(f, locks.get(f.id) ?? 0))
        .filter((f) => f.availableSeats >= passengers);
    return { outbound: withRoom(outbound), inbound: withRoom(inbound) };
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

  /** PostgreSQL first (404 without touching Redis, A5), then the active locks (503 when down). */
  async getFlightMetrics(flightId: string): Promise<FlightOccupancyMetricsDTO> {
    const inventory = await this.repository.findFlightSeatInventory(flightId);
    if (!inventory) throw new NotFoundException('Vuelo no encontrado');

    const locks = await this.seatLocks.getFlightLocks(flightId);
    const lockExpiry = new Map(locks.map((lock) => [lock.seatId, lock.expiresAt]));
    const seats = inventory.seats.map((seat) => toDashboardSeat(seat, lockExpiry.get(seat.id)));
    const { flight } = inventory;

    return {
      flight: {
        id: flight.id,
        flightNumber: flight.flightNumber,
        origin: flight.origin,
        destination: flight.destination,
        departureTime: flight.departureTime.toISOString(),
        arrivalTime: flight.arrivalTime.toISOString(),
        status: flight.status,
      },
      ...computeOccupancyMetrics(seats),
      seats,
      serverTime: new Date().toISOString(),
    };
  }
}

/**
 * Q11: only an AVAILABLE seat with an active lock is LOCKED. A lock left on a BOOKED seat
 * counts as BOOKED, and a lock on a seat outside the inventory never reaches this point.
 */
function toDashboardSeat(seat: InventorySeat, lockExpiresAt?: string): DashboardSeatStateDTO {
  const locked = seat.status === SeatStatus.AVAILABLE && lockExpiresAt !== undefined;
  return {
    id: seat.id,
    seatNumber: seat.seatNumber,
    seatClass: seat.seatClass,
    status: locked ? SeatStatus.LOCKED : seat.status,
    lockExpiresAt: locked ? lockExpiresAt : null,
  };
}
