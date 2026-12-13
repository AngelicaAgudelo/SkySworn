import { NotFoundException } from '@nestjs/common';
import { FlightStatus, hashSessionId, SeatClass, SeatStatus } from '@skysworn/shared';
import type { Flight } from '../flights/flight.entity';
import type { ActiveSeatLock, SeatLockPort } from './ports/seat-lock.port';
import type { Seat } from './seat.entity';
import { SeatLockUnavailableError } from './seat-lock.errors';
import type { SeatsRepository } from './seats.repository';
import { SeatsService } from './seats.service';

const FLIGHT_ID = '11111111-1111-4111-8111-111111111111';
const SESSION_ID = '33333333-3333-4333-8333-333333333333';

const flight = {
  id: FLIGHT_ID,
  flightNumber: 'SK011-1214',
  origin: 'BOG',
  destination: 'MDE',
  departureTime: new Date('2030-01-11T19:45:00Z'),
  arrivalTime: new Date('2030-01-11T20:40:00Z'),
  basePrice: 230_000,
  status: FlightStatus.DELAYED,
} as Flight;

function seat(index: number, overrides: Partial<Seat> = {}): Seat {
  return {
    id: `22222222-2222-4222-8222-${String(index).padStart(12, '0')}`,
    flightId: FLIGHT_ID,
    seatNumber: `1${'ABCDEF'[index]}`,
    rowNumber: 1,
    columnLetter: 'ABCDEF'[index],
    seatClass: SeatClass.BUSINESS,
    priceModifier: 1.8,
    status: SeatStatus.AVAILABLE,
    version: 1,
    ...overrides,
  } as Seat;
}

function lockOn(target: Seat, expiresInMs: number): ActiveSeatLock {
  return {
    seatId: target.id,
    sessionId: SESSION_ID,
    expiresAt: new Date(Date.now() + expiresInMs).toISOString(),
  };
}

function build(seats: Seat[], locks: ActiveSeatLock[] | Error) {
  const repository = {
    findFlightWithSeats: jest.fn().mockResolvedValue(seats.length ? { flight, seats } : null),
  };
  const port = {
    countActiveLocks: jest.fn(),
    getFlightLocks:
      locks instanceof Error
        ? jest.fn().mockRejectedValue(locks)
        : jest.fn().mockResolvedValue(locks),
  };
  const service = new SeatsService(
    repository as unknown as SeatsRepository,
    port as unknown as SeatLockPort,
  );
  return { service, repository, port };
}

describe('SeatsService.getSeatMap', () => {
  it('returns the flight summary and the seats in repository order', async () => {
    const seats = [seat(0), seat(1)];
    const { service, repository, port } = build(seats, []);

    const map = await service.getSeatMap(FLIGHT_ID);

    expect(repository.findFlightWithSeats).toHaveBeenCalledWith(FLIGHT_ID);
    expect(port.getFlightLocks).toHaveBeenCalledWith(FLIGHT_ID);
    expect(map).toEqual({
      flightId: FLIGHT_ID,
      flightNumber: 'SK011-1214',
      origin: 'BOG',
      destination: 'MDE',
      departureTime: '2030-01-11T19:45:00.000Z',
      basePrice: 230_000,
      status: FlightStatus.DELAYED,
      seats: [
        {
          id: seats[0].id,
          flightId: FLIGHT_ID,
          seatNumber: '1A',
          rowNumber: 1,
          columnLetter: 'A',
          seatClass: SeatClass.BUSINESS,
          priceModifier: 1.8,
          status: SeatStatus.AVAILABLE,
          lockedBy: null,
          lockExpiresAt: null,
        },
        expect.objectContaining({ seatNumber: '1B', status: SeatStatus.AVAILABLE }),
      ],
    });
  });

  it('marks a seat with an active lock as LOCKED with the hashed holder, never the raw sessionId', async () => {
    const target = seat(0);
    const lock = lockOn(target, 60_000);
    const { service } = build([target], [lock]);

    const [dto] = (await service.getSeatMap(FLIGHT_ID)).seats;

    expect(dto).toMatchObject({
      status: SeatStatus.LOCKED,
      lockedBy: await hashSessionId(SESSION_ID),
      lockExpiresAt: lock.expiresAt,
    });
    expect(JSON.stringify(dto)).not.toContain(SESSION_ID);
  });

  it('a BOOKED seat in PostgreSQL wins over any lock', async () => {
    const target = seat(0, { status: SeatStatus.BOOKED });
    const { service } = build([target], [lockOn(target, 60_000)]);

    const [dto] = (await service.getSeatMap(FLIGHT_ID)).seats;

    expect(dto).toMatchObject({ status: SeatStatus.BOOKED, lockedBy: null, lockExpiresAt: null });
  });

  it('ignores locks on seats that do not belong to the flight', async () => {
    const { service } = build([seat(0)], [lockOn(seat(5), 60_000)]);

    const { seats } = await service.getSeatMap(FLIGHT_ID);

    expect(seats.map((s) => s.status)).toEqual([SeatStatus.AVAILABLE]);
  });

  it('throws 404 for an unknown flight without reading the lock store', async () => {
    const { service, port } = build([], []);

    await expect(service.getSeatMap(FLIGHT_ID)).rejects.toBeInstanceOf(NotFoundException);
    expect(port.getFlightLocks).not.toHaveBeenCalled();
  });

  it('propagates an unavailable lock store (503)', async () => {
    const { service } = build([seat(0)], new SeatLockUnavailableError(new Error('down')));

    await expect(service.getSeatMap(FLIGHT_ID)).rejects.toBeInstanceOf(SeatLockUnavailableError);
  });
});
