import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { SeatStatus, type FlightStatus, type SeatClass } from '@skysworn/shared';
import { utcDayRange } from '../common/validation/calendar-date';
import type { PersistedSeatStatus } from '../seats/seat.entity';
import { Flight } from './flight.entity';

export interface SeatCounts {
  totalSeats: number;
  bookedSeats: number;
}

export interface FlightWithSeatCounts extends SeatCounts {
  id: string;
  flightNumber: string;
  origin: string;
  destination: string;
  departureTime: Date;
  arrivalTime: Date;
  basePrice: number;
  status: FlightStatus;
}

export interface UpdatedFlight extends FlightWithSeatCounts {
  updatedAt: Date;
}

export interface InventoryFlight {
  id: string;
  flightNumber: string;
  origin: string;
  destination: string;
  departureTime: Date;
  arrivalTime: Date;
  status: FlightStatus;
}

export interface InventorySeat {
  id: string;
  seatNumber: string;
  seatClass: SeatClass;
  status: PersistedSeatStatus;
}

/** Seats ordered by row, then column. */
export interface FlightSeatInventory {
  flight: InventoryFlight;
  seats: InventorySeat[];
}

interface RawFlightRow extends Omit<FlightWithSeatCounts, 'basePrice'> {
  basePrice: string;
}

interface RawUpdatedFlightRow extends RawFlightRow {
  updatedAt: Date;
}

/**
 * One statement: the update and the seat counts of the updated row, so there is no gap
 * between checking that the flight exists and changing it.
 */
const UPDATE_STATUS_SQL = `
  WITH updated AS (
    UPDATE flights SET status = $1, updated_at = now()
    WHERE id = $2
    RETURNING id, flight_number, origin, destination, departure_time, arrival_time,
              base_price, status, updated_at
  )
  SELECT u.id,
         u.flight_number  AS "flightNumber",
         u.origin,
         u.destination,
         u.departure_time AS "departureTime",
         u.arrival_time   AS "arrivalTime",
         u.base_price     AS "basePrice",
         u.status,
         u.updated_at     AS "updatedAt",
         COUNT(s.id)::int AS "totalSeats",
         (COUNT(s.id) FILTER (WHERE s.status = $3))::int AS "bookedSeats"
  FROM updated u
  LEFT JOIN seats s ON s.flight_id = u.id
  GROUP BY u.id, u.flight_number, u.origin, u.destination, u.departure_time,
           u.arrival_time, u.base_price, u.status, u.updated_at`;

@Injectable()
export class FlightsRepository {
  constructor(@InjectRepository(Flight) private readonly flights: Repository<Flight>) {}

  async findByRouteAndDay(
    origin: string,
    destination: string,
    day: string,
  ): Promise<FlightWithSeatCounts[]> {
    const { from, to } = utcDayRange(day);
    const rows = await this.flights
      .createQueryBuilder('f')
      .leftJoin('f.seats', 's')
      .select('f.id', 'id')
      .addSelect('f.flightNumber', 'flightNumber')
      .addSelect('f.origin', 'origin')
      .addSelect('f.destination', 'destination')
      .addSelect('f.departureTime', 'departureTime')
      .addSelect('f.arrivalTime', 'arrivalTime')
      .addSelect('f.basePrice', 'basePrice')
      .addSelect('f.status', 'status')
      .addSelect('COUNT(s.id)::int', 'totalSeats')
      .addSelect('(COUNT(s.id) FILTER (WHERE s.status = :booked))::int', 'bookedSeats')
      .where('f.origin = :origin', { origin })
      .andWhere('f.destination = :destination', { destination })
      .andWhere('f.departureTime >= :from AND f.departureTime < :to', { from, to })
      .setParameter('booked', SeatStatus.BOOKED)
      .groupBy('f.id')
      .orderBy('f.departureTime', 'ASC')
      .addOrderBy('f.flightNumber', 'ASC')
      .getRawMany<RawFlightRow>();

    return rows.map((row) => ({ ...row, basePrice: Number(row.basePrice) }));
  }

  /** Both counts are 0 for an unknown flight. */
  async countSeats(flightId: string): Promise<SeatCounts> {
    const [row] = await this.flights.query<SeatCounts[]>(
      `SELECT COUNT(*)::int AS "totalSeats",
              (COUNT(*) FILTER (WHERE status = $2))::int AS "bookedSeats"
       FROM seats WHERE flight_id = $1`,
      [flightId, SeatStatus.BOOKED],
    );
    return row;
  }

  /** `null` when the flight does not exist. */
  async updateStatus(id: string, status: FlightStatus): Promise<UpdatedFlight | null> {
    const rows = await this.flights.query<RawUpdatedFlightRow[]>(UPDATE_STATUS_SQL, [
      status,
      id,
      SeatStatus.BOOKED,
    ]);
    if (rows.length === 0) return null;
    const [row] = rows;
    return { ...row, basePrice: Number(row.basePrice) };
  }

  /** Only the columns the occupancy metrics need (A1); `null` when the flight does not exist. */
  async findFlightSeatInventory(flightId: string): Promise<FlightSeatInventory | null> {
    const flight = await this.flights.findOne({
      where: { id: flightId },
      select: {
        id: true,
        flightNumber: true,
        origin: true,
        destination: true,
        departureTime: true,
        arrivalTime: true,
        status: true,
      },
    });
    if (!flight) return null;

    const seats = await this.flights.query<InventorySeat[]>(
      `SELECT id, seat_number AS "seatNumber", seat_class AS "seatClass", status
       FROM seats WHERE flight_id = $1
       ORDER BY row_number, column_letter`,
      [flightId],
    );
    const { id, flightNumber, origin, destination, departureTime, arrivalTime, status } = flight;
    return {
      flight: { id, flightNumber, origin, destination, departureTime, arrivalTime, status },
      seats,
    };
  }
}
