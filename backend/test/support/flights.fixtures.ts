import type { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type Redis from 'ioredis';
import { FlightStatus } from '@skysworn/shared';
import { REDIS_CLIENT } from '../../src/common/redis/redis.constants';
import { Flight } from '../../src/flights/flight.entity';
import { Seat, SeatClass, SeatStatus } from '../../src/seats/seat.entity';

export interface FlightFixture {
  flightNumber: string;
  origin: string;
  destination: string;
  departureTime: string;
  durationMinutes?: number;
  basePrice?: number;
  status?: FlightStatus;
  seats?: number;
  bookedSeats?: number;
}

const COLUMNS = ['A', 'B', 'C', 'D', 'E', 'F'];

/** Inserta un vuelo y su mapa de asientos (los primeros `bookedSeats` quedan BOOKED). */
export async function insertFlight(
  dataSource: DataSource,
  fixture: FlightFixture,
): Promise<Flight> {
  const departure = new Date(fixture.departureTime);
  const flight = await dataSource.getRepository(Flight).save({
    flightNumber: fixture.flightNumber,
    origin: fixture.origin,
    destination: fixture.destination,
    departureTime: departure,
    arrivalTime: new Date(departure.getTime() + (fixture.durationMinutes ?? 60) * 60_000),
    basePrice: fixture.basePrice ?? 200_000,
    status: fixture.status ?? FlightStatus.SCHEDULED,
  });

  const total = fixture.seats ?? 120;
  const booked = fixture.bookedSeats ?? 0;
  const seats = Array.from({ length: total }, (_, i) => {
    const rowNumber = Math.floor(i / COLUMNS.length) + 1;
    const columnLetter = COLUMNS[i % COLUMNS.length];
    return {
      flightId: flight.id,
      seatNumber: `${rowNumber}${columnLetter}`,
      rowNumber,
      columnLetter,
      seatClass: SeatClass.ECONOMY,
      priceModifier: 1,
      status: i < booked ? SeatStatus.BOOKED : SeatStatus.AVAILABLE,
    };
  });
  if (seats.length > 0) {
    await dataSource.createQueryBuilder().insert().into(Seat).values(seats).execute();
  }
  return flight;
}

/** Borra los vuelos (y en cascada sus asientos) de las rutas usadas por una prueba. */
export async function deleteFlightsOnRoutes(dataSource: DataSource, airports: string[]) {
  await dataSource
    .createQueryBuilder()
    .delete()
    .from(Flight)
    .where('origin IN (:...airports) OR destination IN (:...airports)', { airports })
    .execute();
}

export function getDataSource(app: INestApplication): DataSource {
  return app.get(DataSource);
}

export function getRedis(app: INestApplication): Redis {
  return app.get<Redis>(REDIS_CLIENT);
}
