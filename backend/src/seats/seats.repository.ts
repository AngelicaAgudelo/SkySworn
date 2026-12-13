import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { Flight } from '../flights/flight.entity';
import { Seat } from './seat.entity';

export interface FlightWithSeats {
  flight: Flight;
  /** Ordered by row, then column. */
  seats: Seat[];
}

export interface FlightSeat {
  flight: Flight;
  /** `null` when the seat does not exist or belongs to another flight. */
  seat: Seat | null;
}

@Injectable()
export class SeatsRepository {
  constructor(
    @InjectRepository(Flight) private readonly flights: Repository<Flight>,
    @InjectRepository(Seat) private readonly seats: Repository<Seat>,
  ) {}

  /** `null` when the flight does not exist. */
  async findFlightWithSeats(flightId: string): Promise<FlightWithSeats | null> {
    const flight = await this.flights.findOneBy({ id: flightId });
    if (!flight) return null;
    const seats = await this.seats.find({
      where: { flightId },
      order: { rowNumber: 'ASC', columnLetter: 'ASC' },
    });
    return { flight, seats };
  }

  /** `null` when the flight does not exist. */
  async findFlightSeat(flightId: string, seatId: string): Promise<FlightSeat | null> {
    const flight = await this.flights.findOneBy({ id: flightId });
    if (!flight) return null;
    const seat = await this.seats.findOneBy({ id: seatId, flightId });
    return { flight, seat };
  }
}
