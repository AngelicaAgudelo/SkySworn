import {
  FlightStatus,
  SeatClass,
  SeatStatus,
  type DashboardSeatStateDTO,
  type FlightOccupancyMetricsDTO,
  type SeatLockedPayload,
} from '@skysworn/shared';
import {
  applyBooked,
  applyEvent,
  applyLocked,
  applyReleased,
  applyStatusChanged,
  expireLocks,
  FEED_LIMIT,
  nextLockExpiry,
  occupancyOf,
  pushFeed,
  snapshotFromMetrics,
  type DashboardSnapshot,
  type FeedEntry,
} from './dashboardEvents';

const FLIGHT = '11111111-1111-4111-8111-111111111111';
const OTHER_FLIGHT = '22222222-2222-4222-8222-222222222222';
const EXPIRES = '2099-12-20T10:05:00.000Z';
const EXPIRES_MS = Date.parse(EXPIRES);

function seat(
  id: string,
  seatNumber: string,
  status: SeatStatus,
  seatClass: SeatClass = SeatClass.ECONOMY,
): DashboardSeatStateDTO {
  return {
    id,
    seatNumber,
    seatClass,
    status,
    lockExpiresAt: status === SeatStatus.LOCKED ? EXPIRES : null,
  };
}

/** 1A Business available, 1B Business locked, 10A Economy booked, 2C Economy available. */
function snapshot(): DashboardSnapshot {
  const metrics: FlightOccupancyMetricsDTO = {
    flight: {
      id: FLIGHT,
      flightNumber: 'SK013-1215',
      origin: 'BOG',
      destination: 'MDE',
      departureTime: '2026-12-16T00:45:00Z',
      arrivalTime: '2026-12-16T01:50:00Z',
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
      BUSINESS: { total: 2, available: 1, locked: 1, booked: 0 },
      ECONOMY: { total: 2, available: 1, locked: 0, booked: 1 },
    },
    seats: [
      seat('s-1a', '1A', SeatStatus.AVAILABLE, SeatClass.BUSINESS),
      seat('s-1b', '1B', SeatStatus.LOCKED, SeatClass.BUSINESS),
      seat('s-10a', '10A', SeatStatus.BOOKED),
      seat('s-2c', '2C', SeatStatus.AVAILABLE),
    ],
    serverTime: '2099-12-20T10:00:00.000Z',
  };
  return snapshotFromMetrics(metrics);
}

const lock = (seatId: string, lockExpiresAt = EXPIRES): SeatLockedPayload => ({
  flightId: FLIGHT,
  seatId,
  lockedBy: 'f'.repeat(64),
  lockExpiresAt,
});

const statusOf = (s: DashboardSnapshot, id: string) => s.seats.get(id)?.status;

function expectInvariant(s: DashboardSnapshot) {
  const { summary, byCabin } = occupancyOf(s);
  for (const counts of [summary, byCabin.BUSINESS, byCabin.ECONOMY]) {
    expect(counts.available + counts.locked + counts.booked).toBe(counts.total);
    expect(Math.min(counts.available, counts.locked, counts.booked)).toBeGreaterThanOrEqual(0);
  }
}

describe('snapshotFromMetrics', () => {
  it('indexes the seats by id with their lock expiry and no lock holder', () => {
    const s = snapshot();
    expect(s.flight.id).toBe(FLIGHT);
    expect(s.seats.get('s-1b')).toEqual({
      id: 's-1b',
      seatNumber: '1B',
      seatClass: SeatClass.BUSINESS,
      status: SeatStatus.LOCKED,
      lockExpiresAt: EXPIRES_MS,
    });
    expect(s.seats.get('s-1a')?.lockExpiresAt).toBeNull();
    expect(occupancyOf(s).summary).toEqual({
      total: 4,
      available: 2,
      locked: 1,
      booked: 1,
      occupancyRate: 25,
      activeDemandRate: 50,
    });
  });
});

describe('applyLocked', () => {
  it('locks an available seat and says so', () => {
    const { snapshot: next, messages } = applyLocked(snapshot(), lock('s-1a'));
    expect(statusOf(next, 's-1a')).toBe(SeatStatus.LOCKED);
    expect(next.seats.get('s-1a')?.lockExpiresAt).toBe(EXPIRES_MS);
    expect(messages).toEqual(['Asiento 1A bloqueado']);
    expect(occupancyOf(next).summary).toMatchObject({ available: 1, locked: 2, booked: 1 });
    expectInvariant(next);
  });

  it('is idempotent: the same lock twice changes nothing the second time', () => {
    const once = applyLocked(snapshot(), lock('s-1a')).snapshot;
    const twice = applyLocked(once, lock('s-1a'));
    expect(twice.snapshot).toBe(once);
    expect(twice.messages).toEqual([]);
    expectInvariant(twice.snapshot);
  });

  it('moves the expiry of a seat already locked without a feed entry', () => {
    const later = '2099-12-20T10:09:00.000Z';
    const { snapshot: next, messages } = applyLocked(snapshot(), lock('s-1b', later));
    expect(next.seats.get('s-1b')?.lockExpiresAt).toBe(Date.parse(later));
    expect(messages).toEqual([]);
  });

  it('never locks a booked seat', () => {
    const s = snapshot();
    const { snapshot: next, messages } = applyLocked(s, lock('s-10a'));
    expect(next).toBe(s);
    expect(messages).toEqual([]);
  });

  it('ignores another flight and an unknown seat (A9)', () => {
    const s = snapshot();
    expect(applyLocked(s, { ...lock('s-1a'), flightId: OTHER_FLIGHT })).toEqual({
      snapshot: s,
      messages: [],
    });
    expect(applyLocked(s, lock('s-unknown'))).toEqual({ snapshot: s, messages: [] });
  });

  it('keeps no lock holder anywhere in the state or the feed', () => {
    const { snapshot: next, messages } = applyLocked(snapshot(), lock('s-1a'));
    const dump = JSON.stringify({ seats: [...next.seats.values()], messages });
    expect(dump).not.toContain('f'.repeat(64));
    expect(dump).not.toContain('lockedBy');
  });
});

describe('applyReleased', () => {
  it.each([
    ['MANUAL', 'Asiento 1B liberado manualmente'],
    ['EXPIRED', 'Asiento 1B liberado por tiempo expirado'],
  ] as const)('frees a locked seat released %s', (reason, text) => {
    const { snapshot: next, messages } = applyReleased(snapshot(), {
      flightId: FLIGHT,
      seatId: 's-1b',
      reason,
    });
    expect(statusOf(next, 's-1b')).toBe(SeatStatus.AVAILABLE);
    expect(next.seats.get('s-1b')?.lockExpiresAt).toBeNull();
    expect(messages).toEqual([text]);
    expectInvariant(next);
  });

  it('is idempotent: releasing an available seat changes nothing', () => {
    const s = snapshot();
    expect(applyReleased(s, { flightId: FLIGHT, seatId: 's-1a', reason: 'MANUAL' })).toEqual({
      snapshot: s,
      messages: [],
    });
  });

  it('never revives a booked seat, whatever the reason', () => {
    const booked = applyBooked(snapshot(), { flightId: FLIGHT, seatIds: ['s-1b'] }).snapshot;
    for (const reason of ['EXPIRED', 'MANUAL'] as const) {
      const result = applyReleased(booked, { flightId: FLIGHT, seatId: 's-1b', reason });
      expect(result.snapshot).toBe(booked);
      expect(result.messages).toEqual([]);
      expectInvariant(result.snapshot);
    }
  });

  it('ignores another flight and an unknown seat (A9)', () => {
    const s = snapshot();
    expect(
      applyReleased(s, { flightId: OTHER_FLIGHT, seatId: 's-1b', reason: 'MANUAL' }).snapshot,
    ).toBe(s);
    expect(
      applyReleased(s, { flightId: FLIGHT, seatId: 's-unknown', reason: 'MANUAL' }).snapshot,
    ).toBe(s);
  });
});

describe('applyBooked', () => {
  it('books seats from AVAILABLE and from LOCKED, naming them by seat order', () => {
    const { snapshot: next, messages } = applyBooked(snapshot(), {
      flightId: FLIGHT,
      seatIds: ['s-2c', 's-1b', 's-1a'],
    });
    expect(['s-1a', 's-1b', 's-2c'].map((id) => statusOf(next, id))).toEqual([
      SeatStatus.BOOKED,
      SeatStatus.BOOKED,
      SeatStatus.BOOKED,
    ]);
    expect(next.seats.get('s-1b')?.lockExpiresAt).toBeNull();
    expect(messages).toEqual(['Asientos 1A, 1B, 2C confirmados']);
    expect(occupancyOf(next).summary).toMatchObject({
      available: 0,
      locked: 0,
      booked: 4,
      occupancyRate: 100,
    });
    expectInvariant(next);
  });

  it('uses the singular for one seat (D5)', () => {
    const { messages } = applyBooked(snapshot(), { flightId: FLIGHT, seatIds: ['s-1a'] });
    expect(messages).toEqual(['Asiento 1A confirmado']);
  });

  it('sorts rows as numbers: 2C before 10A', () => {
    const { messages } = applyBooked(
      applyReleased(snapshot(), { flightId: FLIGHT, seatId: 's-1b', reason: 'MANUAL' }).snapshot,
      { flightId: FLIGHT, seatIds: ['s-2c', 's-1b'] },
    );
    expect(messages).toEqual(['Asientos 1B, 2C confirmados']);
  });

  it('is idempotent and names only the seats that changed', () => {
    const once = applyBooked(snapshot(), { flightId: FLIGHT, seatIds: ['s-1a'] }).snapshot;
    const twice = applyBooked(once, { flightId: FLIGHT, seatIds: ['s-1a'] });
    expect(twice.snapshot).toBe(once);
    expect(twice.messages).toEqual([]);

    const mixed = applyBooked(once, { flightId: FLIGHT, seatIds: ['s-1a', 's-10a', 's-2c'] });
    expect(mixed.messages).toEqual(['Asiento 2C confirmado']);
    expectInvariant(mixed.snapshot);
  });

  it('ignores another flight and skips unknown seats (A9)', () => {
    const s = snapshot();
    expect(applyBooked(s, { flightId: OTHER_FLIGHT, seatIds: ['s-1a'] }).snapshot).toBe(s);
    expect(applyBooked(s, { flightId: FLIGHT, seatIds: ['s-unknown'] })).toEqual({
      snapshot: s,
      messages: [],
    });
    const { messages } = applyBooked(s, { flightId: FLIGHT, seatIds: ['s-unknown', 's-1a'] });
    expect(messages).toEqual(['Asiento 1A confirmado']);
  });
});

describe('applyStatusChanged', () => {
  it.each([
    [FlightStatus.SOLD_OUT, 'Vuelo marcado como Agotado'],
    [FlightStatus.CANCELLED, 'Vuelo marcado como Cancelado'],
    [FlightStatus.DELAYED, 'Vuelo marcado como Retrasado'],
  ])('moves the flight to %s with the status label', (status, text) => {
    const { snapshot: next, messages } = applyStatusChanged(snapshot(), {
      flightId: FLIGHT,
      status,
      updatedAt: '2099-12-20T10:01:00.000Z',
    });
    expect(next.flight.status).toBe(status);
    expect(messages).toEqual([text]);
  });

  it('is idempotent and ignores another flight', () => {
    const s = snapshot();
    const same = { flightId: FLIGHT, status: FlightStatus.SCHEDULED, updatedAt: EXPIRES };
    expect(applyStatusChanged(s, same)).toEqual({ snapshot: s, messages: [] });
    expect(
      applyStatusChanged(s, { ...same, flightId: OTHER_FLIGHT, status: FlightStatus.CANCELLED })
        .snapshot,
    ).toBe(s);
  });
});

describe('applyEvent', () => {
  it('dispatches each of the four events to its reducer', () => {
    const s = snapshot();
    expect(applyEvent(s, { type: 'seat.locked', payload: lock('s-1a') }).messages).toEqual([
      'Asiento 1A bloqueado',
    ]);
    expect(
      applyEvent(s, {
        type: 'seat.released',
        payload: { flightId: FLIGHT, seatId: 's-1b', reason: 'MANUAL' },
      }).messages,
    ).toEqual(['Asiento 1B liberado manualmente']);
    expect(
      applyEvent(s, { type: 'seat.booked', payload: { flightId: FLIGHT, seatIds: ['s-1a'] } })
        .messages,
    ).toEqual(['Asiento 1A confirmado']);
    expect(
      applyEvent(s, {
        type: 'flight.status_changed',
        payload: { flightId: FLIGHT, status: FlightStatus.SOLD_OUT, updatedAt: EXPIRES },
      }).messages,
    ).toEqual(['Vuelo marcado como Agotado']);
  });

  it('keeps the invariant along a long random sequence of events', () => {
    const ids = ['s-1a', 's-1b', 's-10a', 's-2c', 's-unknown'];
    let state = snapshot();
    let seed = 7;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed;
    };
    for (let i = 0; i < 500; i += 1) {
      const seatId = ids[next() % ids.length];
      const kind = next() % 4;
      if (kind === 0) state = applyLocked(state, lock(seatId)).snapshot;
      if (kind === 1)
        state = applyReleased(state, {
          flightId: FLIGHT,
          seatId,
          reason: next() % 2 ? 'MANUAL' : 'EXPIRED',
        }).snapshot;
      if (kind === 2) state = applyBooked(state, { flightId: FLIGHT, seatIds: [seatId] }).snapshot;
      if (kind === 3) state = expireLocks(state, EXPIRES_MS + (next() % 2) * 1000).snapshot;
      expectInvariant(state);
    }
    expect(statusOf(state, 's-10a')).toBe(SeatStatus.BOOKED);
  });
});

describe('local expiry (Q4, A8)', () => {
  it('finds the earliest lock expiry, or none', () => {
    const later = '2099-12-20T10:09:00.000Z';
    const s = applyLocked(snapshot(), lock('s-1a', later)).snapshot;
    expect(nextLockExpiry(s)).toBe(EXPIRES_MS);
    const none = applyReleased(snapshot(), {
      flightId: FLIGHT,
      seatId: 's-1b',
      reason: 'MANUAL',
    }).snapshot;
    expect(nextLockExpiry(none)).toBeNull();
  });

  it('leaves a lock alone before its expiry', () => {
    const s = snapshot();
    expect(expireLocks(s, EXPIRES_MS - 1)).toEqual({ snapshot: s, messages: [] });
  });

  it('frees every lock due by `now` as expired, in seat order', () => {
    const s = applyLocked(snapshot(), lock('s-2c')).snapshot;
    const both = applyLocked(s, lock('s-1a')).snapshot;
    const { snapshot: next, messages } = expireLocks(both, EXPIRES_MS);
    expect(['s-1a', 's-1b', 's-2c'].map((id) => statusOf(next, id))).toEqual([
      SeatStatus.AVAILABLE,
      SeatStatus.AVAILABLE,
      SeatStatus.AVAILABLE,
    ]);
    expect(messages).toEqual([
      'Asiento 1A liberado por tiempo expirado',
      'Asiento 1B liberado por tiempo expirado',
      'Asiento 2C liberado por tiempo expirado',
    ]);
    expectInvariant(next);
  });

  it('turns the late EXPIRED from the worker into a no-op', () => {
    const expired = expireLocks(snapshot(), EXPIRES_MS).snapshot;
    const late = applyReleased(expired, { flightId: FLIGHT, seatId: 's-1b', reason: 'EXPIRED' });
    expect(late.snapshot).toBe(expired);
    expect(late.messages).toEqual([]);
  });
});

describe('pushFeed', () => {
  const at = Date.parse('2099-12-20T15:04:05.000Z');

  it('puts the newest entry first with increasing ids', () => {
    let feed: readonly FeedEntry[] = [];
    feed = pushFeed(feed, ['Asiento 1A bloqueado'], at);
    feed = pushFeed(feed, ['Asiento 1A liberado manualmente', 'Asiento 1B bloqueado'], at + 1000);
    expect(feed.map((e) => [e.id, e.text, e.at])).toEqual([
      [3, 'Asiento 1B bloqueado', at + 1000],
      [2, 'Asiento 1A liberado manualmente', at + 1000],
      [1, 'Asiento 1A bloqueado', at],
    ]);
  });

  it('returns the same feed for no messages', () => {
    const feed = pushFeed([], ['Asiento 1A bloqueado'], at);
    expect(pushFeed(feed, [], at)).toBe(feed);
  });

  it(`keeps only the ${FEED_LIMIT} newest entries`, () => {
    let feed: readonly FeedEntry[] = [];
    for (let i = 1; i <= 25; i += 1) feed = pushFeed(feed, [`Entrada ${i}`], at + i);
    expect(FEED_LIMIT).toBe(20);
    expect(feed).toHaveLength(20);
    expect(feed[0].text).toBe('Entrada 25');
    expect(feed.at(-1)?.text).toBe('Entrada 6');
    expect(feed.map((e) => e.id)).toEqual(Array.from({ length: 20 }, (_, i) => 25 - i));
  });
});
