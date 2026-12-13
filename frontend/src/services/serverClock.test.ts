import { recordServerDate, resetServerClock, serverNow } from './serverClock';

const LOCAL = Date.parse('2026-12-13T12:00:00.000Z');

/** The `Date` header a server whose clock is `offsetMs` ahead sends at local time `at`. */
const dateHeader = (at: number, offsetMs: number) =>
  new Date(Math.floor((at + offsetMs) / 1000) * 1000).toUTCString();

/** One request: sent at `sentAt`, answered by the server half way, received after `rttMs`. */
function sample(sentAt: number, offsetMs: number, rttMs = 40) {
  recordServerDate(dateHeader(sentAt + rttMs / 2, offsetMs), sentAt, sentAt + rttMs);
}

describe('serverClock', () => {
  beforeEach(() => {
    resetServerClock();
    vi.useFakeTimers();
    vi.setSystemTime(LOCAL);
  });

  afterEach(() => vi.useRealTimers());

  it('without any answer yet, uses the local clock', () => {
    expect(serverNow()).toBe(LOCAL);
  });

  it.each([
    ['2 minutes behind', 120_000],
    ['2 minutes ahead', -120_000],
    ['in sync', 0],
  ])('a local clock %s still gives the server time within a second', (_label, offset) => {
    sample(LOCAL - 40, offset);

    expect(Math.abs(serverNow() - (LOCAL + offset))).toBeLessThanOrEqual(1000);
  });

  it('keeps following the server as local time passes', () => {
    sample(LOCAL - 40, 120_000);
    const first = serverNow();

    vi.advanceTimersByTime(30_000);

    expect(serverNow() - first).toBe(30_000);
  });

  it('narrows the estimate with every answer, despite the one-second resolution of Date', () => {
    const offset = 120_350;
    // Requests at different sub-second phases, as a session sends them.
    for (const phase of [0, 130, 270, 410, 560, 690, 820, 950, 75, 615]) {
      sample(LOCAL + phase * 7, offset, 30);
    }

    expect(Math.abs(serverNow() - (LOCAL + offset))).toBeLessThanOrEqual(100);
  });

  it('starts over when the local clock jumps and the answers stop agreeing', () => {
    sample(LOCAL - 40, 120_000);
    sample(LOCAL + 500, 120_000);

    vi.setSystemTime(LOCAL + 300_000);
    sample(LOCAL + 300_000 - 40, 0);

    expect(Math.abs(serverNow() - (LOCAL + 300_000))).toBeLessThanOrEqual(1000);
  });

  it.each([null, '', 'not a date'])(
    'ignores a missing or unreadable Date header (%j)',
    (header) => {
      recordServerDate(header, LOCAL - 40, LOCAL);

      expect(serverNow()).toBe(LOCAL);
    },
  );
});
