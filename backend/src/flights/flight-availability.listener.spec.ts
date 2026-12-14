import { Logger } from '@nestjs/common';
import type { EventEmitter2 } from '@nestjs/event-emitter';
import { FLIGHT_AVAILABILITY_CHANGED, SeatReleaseReason } from '@skysworn/shared';
import { SeatLockUnavailableError } from '../seats/seat-lock.errors';
import type { SeatLockPort } from '../seats/ports/seat-lock.port';
import { FlightAvailabilityListener } from './flight-availability.listener';
import type { FlightsRepository } from './flights.repository';

const FLIGHT_ID = '11111111-1111-4111-8111-111111111111';
const SEAT_ID = '22222222-2222-4222-8222-222222222222';

const repository = { countSeats: jest.fn() };
const seatLocks = { countActiveLocks: jest.fn() };
const events = { emit: jest.fn() };

function listener() {
  return new FlightAvailabilityListener(
    repository as unknown as FlightsRepository,
    seatLocks as unknown as SeatLockPort,
    events as unknown as EventEmitter2,
  );
}

beforeEach(() => {
  jest.resetAllMocks();
  repository.countSeats.mockResolvedValue({ totalSeats: 120, bookedSeats: 6 });
  seatLocks.countActiveLocks.mockResolvedValue(new Map([[FLIGHT_ID, 3]]));
});

describe('FlightAvailabilityListener', () => {
  it('after seat.locked, emits the total minus BOOKED minus active locks', async () => {
    await listener().onSeatLocked({
      flightId: FLIGHT_ID,
      seatId: SEAT_ID,
      lockedBy: 'hash',
      lockExpiresAt: '2026-12-13T12:05:00.000Z',
    });

    expect(repository.countSeats).toHaveBeenCalledWith(FLIGHT_ID);
    expect(seatLocks.countActiveLocks).toHaveBeenCalledWith([FLIGHT_ID]);
    expect(events.emit).toHaveBeenCalledTimes(1);
    expect(events.emit).toHaveBeenCalledWith(FLIGHT_AVAILABILITY_CHANGED, {
      flightId: FLIGHT_ID,
      availableSeats: 111,
    });
  });

  it.each([SeatReleaseReason.MANUAL, SeatReleaseReason.EXPIRED])(
    'after seat.released (%s), emits the recomputed count',
    async (reason) => {
      seatLocks.countActiveLocks.mockResolvedValue(new Map());

      await listener().onSeatReleased({ flightId: FLIGHT_ID, seatId: SEAT_ID, reason });

      expect(events.emit).toHaveBeenCalledWith(FLIGHT_AVAILABILITY_CHANGED, {
        flightId: FLIGHT_ID,
        availableSeats: 114,
      });
    },
  );

  it('after seat.booked, emits the count with the purchased seats as BOOKED and their locks gone', async () => {
    repository.countSeats.mockResolvedValue({ totalSeats: 120, bookedSeats: 8 });
    seatLocks.countActiveLocks.mockResolvedValue(new Map());

    await listener().onSeatBooked({ flightId: FLIGHT_ID, seatIds: [SEAT_ID, 'other-seat'] });

    expect(repository.countSeats).toHaveBeenCalledWith(FLIGHT_ID);
    expect(events.emit).toHaveBeenCalledTimes(1);
    expect(events.emit).toHaveBeenCalledWith(FLIGHT_AVAILABILITY_CHANGED, {
      flightId: FLIGHT_ID,
      availableSeats: 112,
    });
  });

  it('never emits a negative count', async () => {
    repository.countSeats.mockResolvedValue({ totalSeats: 2, bookedSeats: 1 });

    await listener().onSeatReleased({
      flightId: FLIGHT_ID,
      seatId: SEAT_ID,
      reason: SeatReleaseReason.MANUAL,
    });

    expect(events.emit).toHaveBeenCalledWith(FLIGHT_AVAILABILITY_CHANGED, {
      flightId: FLIGHT_ID,
      availableSeats: 0,
    });
  });

  it.each([
    [
      'Redis',
      () =>
        seatLocks.countActiveLocks.mockRejectedValue(
          new SeatLockUnavailableError(new Error('down')),
        ),
    ],
    ['PostgreSQL', () => repository.countSeats.mockRejectedValue(new Error('connection lost'))],
  ])('when %s fails, logs a warning and emits nothing', async (_source, fail) => {
    fail();
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    await expect(
      listener().onSeatReleased({
        flightId: FLIGHT_ID,
        seatId: SEAT_ID,
        reason: SeatReleaseReason.MANUAL,
      }),
    ).resolves.toBeUndefined();

    expect(events.emit).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(FLIGHT_ID));
    warn.mockRestore();
  });
});
