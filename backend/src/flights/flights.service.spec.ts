import { NotFoundException } from '@nestjs/common';
import type { EventEmitter2 } from '@nestjs/event-emitter';
import {
  FLIGHT_STATUS_CHANGED,
  FlightStatus,
  SeatClass,
  SeatStatus,
  TripType,
  type FlightOccupancyMetricsDTO,
} from '@skysworn/shared';
import type { SeatLockPort } from '../seats/ports/seat-lock.port';
import { SeatLockUnavailableError } from '../seats/seat-lock.errors';
import type {
  FlightSeatInventory,
  FlightsRepository,
  FlightWithSeatCounts,
} from './flights.repository';
import { FlightsService } from './flights.service';
import { toFlightDTO } from './flights.mapper';

function row(overrides: Partial<FlightWithSeatCounts> = {}): FlightWithSeatCounts {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    flightNumber: 'SK101-1220',
    origin: 'BOG',
    destination: 'MDE',
    departureTime: new Date('2026-12-20T06:00:00Z'),
    arrivalTime: new Date('2026-12-20T06:55:00Z'),
    basePrice: 250000,
    status: FlightStatus.SCHEDULED,
    totalSeats: 120,
    bookedSeats: 3,
    ...overrides,
  };
}

describe('toFlightDTO', () => {
  it('exposes exactly the 9 public fields with ISO dates', () => {
    const dto = toFlightDTO(row(), 2);
    expect(Object.keys(dto).sort()).toEqual(
      [
        'arrivalTime',
        'availableSeats',
        'basePrice',
        'departureTime',
        'destination',
        'flightNumber',
        'id',
        'origin',
        'status',
      ].sort(),
    );
    expect(dto).toMatchObject({
      departureTime: '2026-12-20T06:00:00.000Z',
      arrivalTime: '2026-12-20T06:55:00.000Z',
      basePrice: 250000,
      availableSeats: 115,
    });
  });

  it('availableSeats is never negative', () => {
    expect(toFlightDTO(row({ totalSeats: 2, bookedSeats: 1 }), 5).availableSeats).toBe(0);
  });
});

const repository = {
  findByRouteAndDay: jest.fn(),
  updateStatus: jest.fn(),
  findFlightSeatInventory: jest.fn(),
};
const seatLocks: jest.Mocked<SeatLockPort> = {
  countActiveLocks: jest.fn(),
  getFlightLocks: jest.fn(),
  acquireLock: jest.fn(),
  releaseLock: jest.fn(),
  getSessionLocks: jest.fn(),
  claimExpiredLocks: jest.fn(),
  verifyOwnership: jest.fn(),
  releaseBookedLocks: jest.fn(),
};
const events = { emit: jest.fn() };
const service = new FlightsService(
  repository as unknown as FlightsRepository,
  seatLocks,
  events as unknown as EventEmitter2,
);

describe('FlightsService.search', () => {
  beforeEach(() => jest.resetAllMocks());

  it('ONE_WAY: queries the route for the day, subtracts locks and returns an empty inbound', async () => {
    const a = row();
    const b = row({ id: '22222222-2222-4222-8222-222222222222', bookedSeats: 0 });
    repository.findByRouteAndDay.mockResolvedValue([a, b]);
    seatLocks.countActiveLocks.mockResolvedValue(new Map([[a.id, 2]]));

    const result = await service.search({
      tripType: TripType.ONE_WAY,
      origin: 'BOG',
      destination: 'MDE',
      departureDate: '2026-12-20',
    });

    expect(repository.findByRouteAndDay).toHaveBeenCalledTimes(1);
    expect(repository.findByRouteAndDay).toHaveBeenCalledWith('BOG', 'MDE', '2026-12-20');
    expect(seatLocks.countActiveLocks).toHaveBeenCalledTimes(1);
    expect(seatLocks.countActiveLocks).toHaveBeenCalledWith([a.id, b.id]);
    expect(result.outbound.map((f) => f.availableSeats)).toEqual([115, 120]);
    expect(result.inbound).toEqual([]);
  });

  it('skips Redis when there are no results', async () => {
    repository.findByRouteAndDay.mockResolvedValue([]);
    const result = await service.search({
      tripType: TripType.ONE_WAY,
      origin: 'BOG',
      destination: 'MDE',
      departureDate: '2026-12-20',
    });
    expect(result).toEqual({ outbound: [], inbound: [] });
    expect(seatLocks.countActiveLocks).not.toHaveBeenCalled();
  });
  it('excludes flights with fewer available seats (locks included) than passengers', async () => {
    const exact = row({ bookedSeats: 116 });
    const short = row({ id: '44444444-4444-4444-8444-444444444444', bookedSeats: 115 });
    repository.findByRouteAndDay.mockResolvedValue([exact, short]);
    seatLocks.countActiveLocks.mockResolvedValue(new Map([[short.id, 2]]));
    const query = {
      tripType: TripType.ONE_WAY,
      origin: 'BOG',
      destination: 'MDE',
      departureDate: '2026-12-20',
    };

    const withFour = await service.search({ ...query, passengers: 4 });
    const withFive = await service.search({ ...query, passengers: 5 });

    expect(withFour.outbound.map((f) => [f.id, f.availableSeats])).toEqual([[exact.id, 4]]);
    expect(withFive.outbound).toEqual([]);
  });

  describe('ROUND_TRIP', () => {
    const query = {
      tripType: TripType.ROUND_TRIP,
      origin: 'BOG',
      destination: 'CTG',
      departureDate: '2026-12-20',
      returnDate: '2026-12-23',
    };
    const out = row({ destination: 'CTG' });
    const back = row({
      id: '33333333-3333-4333-8333-333333333333',
      origin: 'CTG',
      destination: 'BOG',
      bookedSeats: 10,
    });

    it('queries the reversed route on the return date and counts locks once for all flights', async () => {
      repository.findByRouteAndDay.mockImplementation((origin: string) =>
        Promise.resolve(origin === 'BOG' ? [out] : [back]),
      );
      seatLocks.countActiveLocks.mockResolvedValue(new Map([[back.id, 4]]));

      const result = await service.search(query);

      expect(repository.findByRouteAndDay).toHaveBeenCalledTimes(2);
      expect(repository.findByRouteAndDay).toHaveBeenCalledWith('BOG', 'CTG', '2026-12-20');
      expect(repository.findByRouteAndDay).toHaveBeenCalledWith('CTG', 'BOG', '2026-12-23');
      expect(seatLocks.countActiveLocks).toHaveBeenCalledTimes(1);
      expect(seatLocks.countActiveLocks).toHaveBeenCalledWith([out.id, back.id]);
      expect(result.outbound.map((f) => [f.id, f.availableSeats])).toEqual([[out.id, 117]]);
      expect(result.inbound.map((f) => [f.id, f.availableSeats])).toEqual([[back.id, 106]]);
    });

    it('runs both route queries in parallel', async () => {
      const pending: Array<() => void> = [];
      repository.findByRouteAndDay.mockImplementation(
        () => new Promise((resolve) => pending.push(() => resolve([]))),
      );

      const search = service.search(query);
      await Promise.resolve();
      expect(repository.findByRouteAndDay).toHaveBeenCalledTimes(2);
      pending.forEach((release) => release());
      await expect(search).resolves.toEqual({ outbound: [], inbound: [] });
      expect(seatLocks.countActiveLocks).not.toHaveBeenCalled();
    });

    it('applies the passengers filter to both legs', async () => {
      repository.findByRouteAndDay.mockImplementation((origin: string) =>
        Promise.resolve(origin === 'BOG' ? [out] : [back]),
      );
      seatLocks.countActiveLocks.mockResolvedValue(new Map([[back.id, 4]]));

      const result = await service.search({ ...query, passengers: 107 });

      expect(result.outbound.map((f) => f.id)).toEqual([out.id]);
      expect(result.inbound).toEqual([]);
    });

    it('returns inbound flights even when there is no outbound flight', async () => {
      repository.findByRouteAndDay.mockImplementation((origin: string) =>
        Promise.resolve(origin === 'BOG' ? [] : [back]),
      );
      seatLocks.countActiveLocks.mockResolvedValue(new Map());

      const result = await service.search(query);

      expect(result.outbound).toEqual([]);
      expect(result.inbound.map((f) => f.id)).toEqual([back.id]);
    });
  });
});

describe('FlightsService.updateStatus', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const updatedAt = new Date('2026-12-12T15:30:00.123Z');

  beforeEach(() => jest.resetAllMocks());

  it('persists, emits flight.status_changed once and returns the DTO with live seats', async () => {
    repository.updateStatus.mockResolvedValue({
      ...row({ status: FlightStatus.DELAYED, bookedSeats: 3 }),
      updatedAt,
    });
    seatLocks.countActiveLocks.mockResolvedValue(new Map([[id, 2]]));

    const result = await service.updateStatus(id, FlightStatus.DELAYED);

    expect(repository.updateStatus).toHaveBeenCalledWith(id, FlightStatus.DELAYED);
    expect(events.emit).toHaveBeenCalledTimes(1);
    expect(events.emit).toHaveBeenCalledWith(FLIGHT_STATUS_CHANGED, {
      flightId: id,
      status: FlightStatus.DELAYED,
      updatedAt: '2026-12-12T15:30:00.123Z',
    });
    expect(seatLocks.countActiveLocks).toHaveBeenCalledWith([id]);
    expect(result).toEqual(toFlightDTO(row({ status: FlightStatus.DELAYED }), 2));
  });

  it('emits only after the change is persisted', async () => {
    let persist: (value: unknown) => void = () => undefined;
    repository.updateStatus.mockReturnValue(new Promise((resolve) => (persist = resolve)));
    seatLocks.countActiveLocks.mockResolvedValue(new Map());

    const pending = service.updateStatus(id, FlightStatus.CANCELLED);
    await Promise.resolve();
    expect(events.emit).not.toHaveBeenCalled();

    persist({ ...row({ status: FlightStatus.CANCELLED }), updatedAt });
    await pending;
    expect(events.emit).toHaveBeenCalledTimes(1);
  });

  it('unknown flight → NotFoundException and no event', async () => {
    repository.updateStatus.mockResolvedValue(null);

    await expect(service.updateStatus(id, FlightStatus.DELAYED)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(events.emit).not.toHaveBeenCalled();
    expect(seatLocks.countActiveLocks).not.toHaveBeenCalled();
  });
});

describe('FlightsService.getFlightMetrics', () => {
  const flightId = '11111111-1111-4111-8111-111111111111';
  const seatId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const sessionId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const lockExpiresAt = '2026-12-20T05:10:00.000Z';

  function inventory(): FlightSeatInventory {
    return {
      flight: {
        id: flightId,
        flightNumber: 'SK101-1220',
        origin: 'BOG',
        destination: 'MDE',
        departureTime: new Date('2026-12-20T06:00:00Z'),
        arrivalTime: new Date('2026-12-20T06:55:00Z'),
        status: FlightStatus.SCHEDULED,
      },
      seats: [
        {
          id: seatId(1),
          seatNumber: '1A',
          seatClass: SeatClass.BUSINESS,
          status: SeatStatus.BOOKED,
        },
        {
          id: seatId(2),
          seatNumber: '1B',
          seatClass: SeatClass.BUSINESS,
          status: SeatStatus.AVAILABLE,
        },
        {
          id: seatId(3),
          seatNumber: '5A',
          seatClass: SeatClass.ECONOMY,
          status: SeatStatus.AVAILABLE,
        },
        {
          id: seatId(4),
          seatNumber: '5B',
          seatClass: SeatClass.ECONOMY,
          status: SeatStatus.AVAILABLE,
        },
      ],
    };
  }

  beforeEach(() => {
    jest.resetAllMocks();
    jest.useFakeTimers({ now: new Date('2026-12-20T05:00:00.000Z') });
  });

  afterEach(() => jest.useRealTimers());

  it('unknown flight → NotFoundException without asking Redis (A5)', async () => {
    repository.findFlightSeatInventory.mockResolvedValue(null);

    await expect(service.getFlightMetrics(flightId)).rejects.toThrow(
      new NotFoundException('Vuelo no encontrado'),
    );
    expect(repository.findFlightSeatInventory).toHaveBeenCalledWith(flightId);
    expect(seatLocks.getFlightLocks).not.toHaveBeenCalled();
  });

  it('combines the inventory with the active locks into the metrics DTO', async () => {
    repository.findFlightSeatInventory.mockResolvedValue(inventory());
    seatLocks.getFlightLocks.mockResolvedValue([
      { seatId: seatId(3), sessionId, expiresAt: lockExpiresAt },
    ]);

    const result = await service.getFlightMetrics(flightId);

    expect(seatLocks.getFlightLocks).toHaveBeenCalledWith(flightId);
    expect(result).toEqual<FlightOccupancyMetricsDTO>({
      flight: {
        id: flightId,
        flightNumber: 'SK101-1220',
        origin: 'BOG',
        destination: 'MDE',
        departureTime: '2026-12-20T06:00:00.000Z',
        arrivalTime: '2026-12-20T06:55:00.000Z',
        status: FlightStatus.SCHEDULED,
      },
      summary: {
        total: 4,
        available: 2,
        locked: 1,
        booked: 1,
        occupancyRate: 25,
        activeDemandRate: 50,
      },
      byCabin: {
        BUSINESS: { total: 2, available: 1, locked: 0, booked: 1 },
        ECONOMY: { total: 2, available: 1, locked: 1, booked: 0 },
      },
      seats: [
        {
          id: seatId(1),
          seatNumber: '1A',
          seatClass: SeatClass.BUSINESS,
          status: SeatStatus.BOOKED,
          lockExpiresAt: null,
        },
        {
          id: seatId(2),
          seatNumber: '1B',
          seatClass: SeatClass.BUSINESS,
          status: SeatStatus.AVAILABLE,
          lockExpiresAt: null,
        },
        {
          id: seatId(3),
          seatNumber: '5A',
          seatClass: SeatClass.ECONOMY,
          status: SeatStatus.LOCKED,
          lockExpiresAt,
        },
        {
          id: seatId(4),
          seatNumber: '5B',
          seatClass: SeatClass.ECONOMY,
          status: SeatStatus.AVAILABLE,
          lockExpiresAt: null,
        },
      ],
      serverTime: '2026-12-20T05:00:00.000Z',
    });
  });

  it('Q11: a lock on a BOOKED seat counts as BOOKED and carries no lockExpiresAt', async () => {
    repository.findFlightSeatInventory.mockResolvedValue(inventory());
    seatLocks.getFlightLocks.mockResolvedValue([
      { seatId: seatId(1), sessionId, expiresAt: lockExpiresAt },
    ]);

    const result = await service.getFlightMetrics(flightId);

    expect(result.seats[0]).toMatchObject({ status: SeatStatus.BOOKED, lockExpiresAt: null });
    expect(result.summary).toMatchObject({ total: 4, available: 3, locked: 0, booked: 1 });
  });

  it('Q11: a lock on a seat outside the flight inventory is ignored', async () => {
    repository.findFlightSeatInventory.mockResolvedValue(inventory());
    seatLocks.getFlightLocks.mockResolvedValue([
      { seatId: seatId(99), sessionId, expiresAt: lockExpiresAt },
    ]);

    const result = await service.getFlightMetrics(flightId);

    expect(result.summary).toMatchObject({ total: 4, available: 3, locked: 0, booked: 1 });
    expect(result.seats.map((s) => s.id)).toEqual([seatId(1), seatId(2), seatId(3), seatId(4)]);
  });

  it('sets lockExpiresAt only on LOCKED seats', async () => {
    repository.findFlightSeatInventory.mockResolvedValue(inventory());
    seatLocks.getFlightLocks.mockResolvedValue([
      { seatId: seatId(2), sessionId, expiresAt: lockExpiresAt },
      { seatId: seatId(4), sessionId, expiresAt: '2026-12-20T05:09:00.000Z' },
    ]);

    const result = await service.getFlightMetrics(flightId);

    for (const seat of result.seats) {
      if (seat.status === SeatStatus.LOCKED) expect(seat.lockExpiresAt).toEqual(expect.any(String));
      else expect(seat.lockExpiresAt).toBeNull();
    }
    expect(result.seats.filter((s) => s.status === SeatStatus.LOCKED)).toHaveLength(2);
  });

  it('never exposes the lock holder session', async () => {
    repository.findFlightSeatInventory.mockResolvedValue(inventory());
    seatLocks.getFlightLocks.mockResolvedValue([
      { seatId: seatId(2), sessionId, expiresAt: lockExpiresAt },
    ]);

    const serialized = JSON.stringify(await service.getFlightMetrics(flightId));

    expect(serialized).not.toContain(sessionId);
    expect(serialized).not.toMatch(/sessionId|lockedBy|session/i);
  });

  it('propagates SeatLockUnavailableError (fail-closed 503)', async () => {
    repository.findFlightSeatInventory.mockResolvedValue(inventory());
    seatLocks.getFlightLocks.mockRejectedValue(new SeatLockUnavailableError(new Error('down')));

    await expect(service.getFlightMetrics(flightId)).rejects.toBeInstanceOf(
      SeatLockUnavailableError,
    );
  });
});
