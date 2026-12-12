import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import type { FlightStatus } from '@skysworn/shared';
import { utcDayRange } from '../common/validation/calendar-date';
import { SeatStatus } from '../seats/seat.entity';
import { Flight } from './flight.entity';

export interface FlightWithSeatCounts {
  id: string;
  flightNumber: string;
  origin: string;
  destination: string;
  departureTime: Date;
  arrivalTime: Date;
  basePrice: number;
  status: FlightStatus;
  totalSeats: number;
  bookedSeats: number;
}

interface RawFlightRow extends Omit<FlightWithSeatCounts, 'basePrice'> {
  basePrice: string;
}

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
}
