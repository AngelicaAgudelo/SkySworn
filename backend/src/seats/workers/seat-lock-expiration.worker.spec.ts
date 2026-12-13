import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { SEAT_RELEASED, SeatReleaseReason, type SeatReleasedPayload } from '@skysworn/shared';
import type { EnvironmentVariables } from '../../common/config/env.validation';
import type { ClaimExpiredLocksResult, SeatLockPort } from '../ports/seat-lock.port';
import { SeatLockUnavailableError } from '../seat-lock.errors';
import { SeatLockExpirationWorker } from './seat-lock-expiration.worker';

const FLIGHT_A = '11111111-1111-4111-8111-111111111111';
const FLIGHT_B = '33333333-3333-4333-8333-333333333333';
const SEAT_1 = '22222222-2222-4222-8222-222222222221';
const SEAT_2 = '22222222-2222-4222-8222-222222222222';
const SEAT_3 = '22222222-2222-4222-8222-222222222223';
const INTERVAL_MS = 5000;

const seatLocks = { claimExpiredLocks: jest.fn<Promise<ClaimExpiredLocksResult>, [number]>() };
let events: EventEmitter2;
let released: SeatReleasedPayload[];

function config(interval = INTERVAL_MS) {
  return {
    get: (key: keyof EnvironmentVariables) =>
      key === 'SEAT_LOCK_SWEEP_INTERVAL_MS' ? interval : undefined,
  } as unknown as ConfigService<EnvironmentVariables, true>;
}

function worker(interval?: number) {
  return new SeatLockExpirationWorker(
    seatLocks as unknown as SeatLockPort,
    events,
    config(interval),
  );
}

const batch = (claimed: ClaimExpiredLocksResult['claimed'], hasMore = false) => ({
  claimed,
  hasMore,
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

let warn: jest.SpyInstance;
let log: jest.SpyInstance;
let error: jest.SpyInstance;

beforeEach(() => {
  jest.resetAllMocks();
  events = new EventEmitter2();
  released = [];
  events.on(SEAT_RELEASED, (payload: SeatReleasedPayload) => released.push(payload));
  seatLocks.claimExpiredLocks.mockResolvedValue(batch([]));
  warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  error = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('SeatLockExpirationWorker.sweep', () => {
  it('emits seat.released EXPIRED once per claimed lock, in claim order', async () => {
    seatLocks.claimExpiredLocks.mockResolvedValueOnce(
      batch([
        { flightId: FLIGHT_A, seatId: SEAT_1 },
        { flightId: FLIGHT_B, seatId: SEAT_2 },
      ]),
    );

    await expect(worker().sweep()).resolves.toBe(2);

    expect(released).toEqual([
      { flightId: FLIGHT_A, seatId: SEAT_1, reason: SeatReleaseReason.EXPIRED },
      { flightId: FLIGHT_B, seatId: SEAT_2, reason: SeatReleaseReason.EXPIRED },
    ]);
  });

  it('emits nothing when no lock expired', async () => {
    await expect(worker().sweep()).resolves.toBe(0);
    expect(released).toEqual([]);
    expect(seatLocks.claimExpiredLocks).toHaveBeenCalledTimes(1);
  });

  it('keeps claiming while the batch was full, and emits each batch before the next claim', async () => {
    const emittedBeforeSecondClaim: number[] = [];
    seatLocks.claimExpiredLocks
      .mockResolvedValueOnce(batch([{ flightId: FLIGHT_A, seatId: SEAT_1 }], true))
      .mockImplementationOnce(async () => {
        emittedBeforeSecondClaim.push(released.length);
        return batch([{ flightId: FLIGHT_A, seatId: SEAT_2 }], true);
      })
      .mockResolvedValueOnce(batch([{ flightId: FLIGHT_A, seatId: SEAT_3 }]));

    await expect(worker().sweep()).resolves.toBe(3);

    expect(seatLocks.claimExpiredLocks).toHaveBeenCalledTimes(3);
    expect(emittedBeforeSecondClaim).toEqual([1]);
    expect(released.map((p) => p.seatId)).toEqual([SEAT_1, SEAT_2, SEAT_3]);
  });

  it('stops after a bounded number of full batches, leaving the rest to the next sweep', async () => {
    seatLocks.claimExpiredLocks.mockResolvedValue(
      batch([{ flightId: FLIGHT_A, seatId: SEAT_1 }], true),
    );

    await worker().sweep();

    const calls = seatLocks.claimExpiredLocks.mock.calls.length;
    expect(calls).toBeGreaterThan(1);
    expect(calls).toBeLessThanOrEqual(100);
  });

  it('a listener that throws does not stop the other events of the sweep', async () => {
    seatLocks.claimExpiredLocks.mockResolvedValueOnce(
      batch([
        { flightId: FLIGHT_A, seatId: SEAT_1 },
        { flightId: FLIGHT_A, seatId: SEAT_2 },
      ]),
    );
    let first = true;
    events.prependListener(SEAT_RELEASED, () => {
      if (first) {
        first = false;
        throw new Error('listener failed');
      }
    });

    await expect(worker().sweep()).resolves.toBe(2);

    expect(released.map((p) => p.seatId)).toEqual([SEAT_2]);
    expect(error).toHaveBeenCalledTimes(1);
  });
});

describe('SeatLockExpirationWorker.tick (D4)', () => {
  it('never rejects when Redis is down, and warns once per outage', async () => {
    seatLocks.claimExpiredLocks.mockRejectedValue(new SeatLockUnavailableError(new Error('down')));
    const w = worker();

    await expect(w.tick()).resolves.toBeUndefined();
    await expect(w.tick()).resolves.toBeUndefined();
    await expect(w.tick()).resolves.toBeUndefined();

    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toMatch(/expired seat locks/i);
    expect(released).toEqual([]);
  });

  it('logs the recovery once, and warns again on the next outage', async () => {
    const down = new SeatLockUnavailableError(new Error('down'));
    seatLocks.claimExpiredLocks
      .mockRejectedValueOnce(down)
      .mockResolvedValueOnce(batch([{ flightId: FLIGHT_A, seatId: SEAT_1 }]))
      .mockResolvedValueOnce(batch([]))
      .mockRejectedValueOnce(down);
    const w = worker();

    await w.tick();
    await w.tick();
    await w.tick();
    await w.tick();

    expect(warn).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledTimes(1);
    expect(released.map((p) => p.seatId)).toEqual([SEAT_1]);
  });

  it('does not start a sweep while the previous one is still running', async () => {
    const pending = deferred<ClaimExpiredLocksResult>();
    seatLocks.claimExpiredLocks.mockReturnValueOnce(pending.promise);
    const w = worker();

    const first = w.tick();
    await w.tick();
    expect(seatLocks.claimExpiredLocks).toHaveBeenCalledTimes(1);

    pending.resolve(batch([]));
    await first;
    await w.tick();
    expect(seatLocks.claimExpiredLocks).toHaveBeenCalledTimes(2);
  });
});

describe('SeatLockExpirationWorker lifecycle (D3)', () => {
  it('sweeps every SEAT_LOCK_SWEEP_INTERVAL_MS once the application started', async () => {
    jest.useFakeTimers();
    const w = worker(200);

    w.onApplicationBootstrap();
    expect(seatLocks.claimExpiredLocks).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(200);
    expect(seatLocks.claimExpiredLocks).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(400);
    expect(seatLocks.claimExpiredLocks).toHaveBeenCalledTimes(3);

    await w.onModuleDestroy();
  });

  it('stops sweeping on module destroy, so the process can exit', async () => {
    jest.useFakeTimers();
    const w = worker(200);
    w.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(200);

    await w.onModuleDestroy();
    await jest.advanceTimersByTimeAsync(2000);

    expect(seatLocks.claimExpiredLocks).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('waits for a sweep in flight before the module is destroyed', async () => {
    jest.useFakeTimers();
    const pending = deferred<ClaimExpiredLocksResult>();
    seatLocks.claimExpiredLocks.mockReturnValueOnce(pending.promise);
    const w = worker(200);
    w.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(200);

    let destroyed = false;
    const destroying = w.onModuleDestroy().then(() => {
      destroyed = true;
    });
    await Promise.resolve();
    expect(destroyed).toBe(false);

    pending.resolve(batch([{ flightId: FLIGHT_A, seatId: SEAT_1 }]));
    await destroying;
    expect(released.map((p) => p.seatId)).toEqual([SEAT_1]);
  });

  it('destroying a worker that never started is harmless', async () => {
    await expect(worker().onModuleDestroy()).resolves.toBeUndefined();
  });
});
