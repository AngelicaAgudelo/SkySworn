import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { EventEmitter2 } from '@nestjs/event-emitter';
import {
  FlightStatus,
  hashSessionId,
  SEAT_LOCKED,
  SEAT_RELEASED,
  SeatClass,
  SeatReleaseReason,
  SeatStatus,
} from '@skysworn/shared';
import type { EnvironmentVariables } from '../common/config/env.validation';
import type { Flight } from '../flights/flight.entity';
import type {
  AcquireLockResult,
  ActiveSeatLock,
  ReleaseLockOutcome,
  SeatLockPort,
} from './ports/seat-lock.port';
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

const TTL_SECONDS = 300;
// Not the default 120000, so the test proves the fee comes from config (HU3 Q4).
const BAG_FEE_COP = 95_000;

function newService(repository: object, port: object) {
  const events = { emit: jest.fn() };
  const config = {
    get: jest.fn((key: keyof EnvironmentVariables) =>
      key === 'EXTRA_BAGGAGE_FEE_COP' ? BAG_FEE_COP : TTL_SECONDS,
    ),
  };
  const service = new SeatsService(
    repository as unknown as SeatsRepository,
    port as unknown as SeatLockPort,
    events as unknown as EventEmitter2,
    config as unknown as ConfigService<EnvironmentVariables, true>,
  );
  return { service, events, config };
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
  return { ...newService(repository, port), repository, port };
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
      extraBaggageFeeCop: BAG_FEE_COP,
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

describe('SeatsService.lock', () => {
  const target = seat(2);
  const expiresAt = '2030-01-11T19:00:00.000Z';
  const held: ActiveSeatLock = { seatId: target.id, sessionId: SESSION_ID, expiresAt };

  function buildLock(
    found: { flight: Flight; seat: Seat | null } | null,
    result: AcquireLockResult | Error = { outcome: 'ACQUIRED', lock: held },
  ) {
    const repository = { findFlightSeat: jest.fn().mockResolvedValue(found) };
    const port = {
      acquireLock:
        result instanceof Error
          ? jest.fn().mockRejectedValue(result)
          : jest.fn().mockResolvedValue(result),
    };
    return { ...newService(repository, port), repository, port };
  }

  async function conflictMessage(promise: Promise<unknown>): Promise<string> {
    const error = await promise.then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ConflictException);
    return (error as ConflictException).message;
  }

  it('locks an available seat and returns it LOCKED with the hashed holder', async () => {
    const { service, repository, port } = buildLock({ flight, seat: target });

    const dto = await service.lock(FLIGHT_ID, target.id, { sessionId: SESSION_ID, maxSeats: 2 });

    expect(repository.findFlightSeat).toHaveBeenCalledWith(FLIGHT_ID, target.id);
    expect(port.acquireLock).toHaveBeenCalledWith({
      flightId: FLIGHT_ID,
      seatId: target.id,
      sessionId: SESSION_ID,
      maxSeats: 2,
      ttlSeconds: TTL_SECONDS,
    });
    expect(dto).toMatchObject({
      id: target.id,
      status: SeatStatus.LOCKED,
      lockedBy: await hashSessionId(SESSION_ID),
      lockExpiresAt: expiresAt,
    });
    expect(JSON.stringify(dto)).not.toContain(SESSION_ID);
  });

  it.each([
    [undefined, 6],
    [6, 6],
    [3, 3],
  ])('caps maxSeats=%p at %i seats per session and flight', async (maxSeats, cap) => {
    const { service, port } = buildLock({ flight, seat: target });

    await service.lock(FLIGHT_ID, target.id, { sessionId: SESSION_ID, maxSeats });

    expect(port.acquireLock).toHaveBeenCalledWith(expect.objectContaining({ maxSeats: cap }));
  });

  it('emits seat.locked on the internal bus for a new lock', async () => {
    const { service, events } = buildLock({ flight, seat: target });

    await service.lock(FLIGHT_ID, target.id, { sessionId: SESSION_ID });

    expect(events.emit).toHaveBeenCalledTimes(1);
    expect(events.emit).toHaveBeenCalledWith(SEAT_LOCKED, {
      flightId: FLIGHT_ID,
      seatId: target.id,
      lockedBy: await hashSessionId(SESSION_ID),
      lockExpiresAt: expiresAt,
    });
  });

  it('returns the lock the session already holds without a new event (Q9)', async () => {
    const { service, events } = buildLock(
      { flight, seat: target },
      { outcome: 'ALREADY_HELD', lock: held },
    );

    const dto = await service.lock(FLIGHT_ID, target.id, { sessionId: SESSION_ID });

    expect(dto).toMatchObject({ status: SeatStatus.LOCKED, lockExpiresAt: expiresAt });
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown flight without touching the lock store', async () => {
    const { service, port } = buildLock(null);

    await expect(service.lock(FLIGHT_ID, target.id, { sessionId: SESSION_ID })).rejects.toThrow(
      new NotFoundException('Vuelo no encontrado'),
    );
    expect(port.acquireLock).not.toHaveBeenCalled();
  });

  it('answers 404 for a seat that does not belong to the flight', async () => {
    const { service, port } = buildLock({ flight, seat: null });

    await expect(service.lock(FLIGHT_ID, target.id, { sessionId: SESSION_ID })).rejects.toThrow(
      new NotFoundException('Asiento no encontrado'),
    );
    expect(port.acquireLock).not.toHaveBeenCalled();
  });

  it.each([FlightStatus.CANCELLED, FlightStatus.SOLD_OUT])(
    'answers 409 on a %s flight',
    async (status) => {
      const { service, port } = buildLock({
        flight: { ...flight, status } as Flight,
        seat: target,
      });

      expect(
        await conflictMessage(service.lock(FLIGHT_ID, target.id, { sessionId: SESSION_ID })),
      ).toBe('El vuelo no admite selección de asientos');
      expect(port.acquireLock).not.toHaveBeenCalled();
    },
  );

  it.each([FlightStatus.SCHEDULED, FlightStatus.DELAYED])(
    'locks on a %s flight',
    async (status) => {
      const { service } = buildLock({ flight: { ...flight, status } as Flight, seat: target });

      await expect(
        service.lock(FLIGHT_ID, target.id, { sessionId: SESSION_ID }),
      ).resolves.toMatchObject({ status: SeatStatus.LOCKED });
    },
  );

  it('answers 409 for a BOOKED seat', async () => {
    const booked = seat(2, { status: SeatStatus.BOOKED });
    const { service, port } = buildLock({ flight, seat: booked });

    expect(
      await conflictMessage(service.lock(FLIGHT_ID, booked.id, { sessionId: SESSION_ID })),
    ).toBe('El asiento ya está reservado');
    expect(port.acquireLock).not.toHaveBeenCalled();
  });

  it('answers 409 when another session holds the seat', async () => {
    const { service, events } = buildLock({ flight, seat: target }, { outcome: 'TAKEN' });

    expect(
      await conflictMessage(service.lock(FLIGHT_ID, target.id, { sessionId: SESSION_ID })),
    ).toBe('Este asiento acaba de ser seleccionado por otro pasajero');
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers 409 when the session reached its seat cap', async () => {
    const { service, events } = buildLock({ flight, seat: target }, { outcome: 'LIMIT_REACHED' });

    expect(
      await conflictMessage(
        service.lock(FLIGHT_ID, target.id, { sessionId: SESSION_ID, maxSeats: 2 }),
      ),
    ).toBe('Ya seleccionaste el máximo de 2 asientos para este vuelo');
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('propagates an unavailable lock store (503)', async () => {
    const { service } = buildLock(
      { flight, seat: target },
      new SeatLockUnavailableError(new Error('down')),
    );

    await expect(
      service.lock(FLIGHT_ID, target.id, { sessionId: SESSION_ID }),
    ).rejects.toBeInstanceOf(SeatLockUnavailableError);
  });
});

describe('SeatsService.release', () => {
  const SEAT_ID = '22222222-2222-4222-8222-000000000000';

  function buildRelease(outcome: ReleaseLockOutcome | Error) {
    const repository = { findFlightSeat: jest.fn(), findFlightWithSeats: jest.fn() };
    const port = {
      releaseLock:
        outcome instanceof Error
          ? jest.fn().mockRejectedValue(outcome)
          : jest.fn().mockResolvedValue(outcome),
    };
    return { ...newService(repository, port), repository, port };
  }

  it('releases the session lock and answers the seat as AVAILABLE', async () => {
    const { service, port } = buildRelease('RELEASED');

    await expect(service.release(FLIGHT_ID, SEAT_ID, SESSION_ID)).resolves.toEqual({
      flightId: FLIGHT_ID,
      seatId: SEAT_ID,
      status: SeatStatus.AVAILABLE,
    });
    expect(port.releaseLock).toHaveBeenCalledWith({
      flightId: FLIGHT_ID,
      seatId: SEAT_ID,
      sessionId: SESSION_ID,
    });
  });

  it('decides with the lock store alone, without reading PostgreSQL', async () => {
    const { service, repository } = buildRelease('RELEASED');

    await service.release(FLIGHT_ID, SEAT_ID, SESSION_ID);

    expect(repository.findFlightSeat).not.toHaveBeenCalled();
    expect(repository.findFlightWithSeats).not.toHaveBeenCalled();
  });

  it('emits seat.released (MANUAL) once on the internal bus', async () => {
    const { service, events } = buildRelease('RELEASED');

    await service.release(FLIGHT_ID, SEAT_ID, SESSION_ID);

    expect(events.emit).toHaveBeenCalledTimes(1);
    expect(events.emit).toHaveBeenCalledWith(SEAT_RELEASED, {
      flightId: FLIGHT_ID,
      seatId: SEAT_ID,
      reason: SeatReleaseReason.MANUAL,
    });
  });

  it('answers 403 when another session holds the lock, without an event', async () => {
    const { service, events } = buildRelease('NOT_OWNER');

    await expect(service.release(FLIGHT_ID, SEAT_ID, SESSION_ID)).rejects.toThrow(
      new ForbiddenException('Este asiento está seleccionado por otro pasajero'),
    );
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers 404 when there is no active lock, without an event', async () => {
    const { service, events } = buildRelease('NOT_FOUND');

    await expect(service.release(FLIGHT_ID, SEAT_ID, SESSION_ID)).rejects.toThrow(
      new NotFoundException('Este asiento ya no está seleccionado'),
    );
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('propagates an unavailable lock store (503) without an event', async () => {
    const { service, events } = buildRelease(new SeatLockUnavailableError(new Error('down')));

    await expect(service.release(FLIGHT_ID, SEAT_ID, SESSION_ID)).rejects.toBeInstanceOf(
      SeatLockUnavailableError,
    );
    expect(events.emit).not.toHaveBeenCalled();
  });
});
