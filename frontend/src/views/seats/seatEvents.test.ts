import { SeatStatus, type SeatDTO } from '@skysworn/shared';
import { BOOKED, buildSeatMap, FLIGHT_ID, LOCKED_BY_OTHER } from '../../test/seatMap';
import { applySeatBooked, applySeatReleased, findSeat } from './seatEvents';

const map = buildSeatMap({ '4A': BOOKED, '7B': LOCKED_BY_OTHER });
const id = (seatNumber: string) =>
  (map.seats.find((seat) => seat.seatNumber === seatNumber) as SeatDTO).id;

describe('applySeatBooked', () => {
  it('turns available and locked seats BOOKED and drops their lock', () => {
    const next = applySeatBooked(map, { flightId: FLIGHT_ID, seatIds: [id('5C'), id('7B')] });

    for (const seatNumber of ['5C', '7B']) {
      expect(findSeat(next, id(seatNumber))).toMatchObject({
        status: SeatStatus.BOOKED,
        lockedBy: null,
        lockExpiresAt: null,
      });
    }
    expect(findSeat(next, id('5D'))).toBe(findSeat(map, id('5D')));
  });

  it('returns the same map when every seat is already BOOKED or unknown', () => {
    expect(applySeatBooked(map, { flightId: FLIGHT_ID, seatIds: [id('4A'), 'unknown'] })).toBe(map);
  });

  it('applied twice changes nothing more', () => {
    const payload = { flightId: FLIGHT_ID, seatIds: [id('5C')] };
    const once = applySeatBooked(map, payload);

    expect(applySeatBooked(once, payload)).toBe(once);
  });

  it('a seat.released after it leaves the BOOKED seat as it is (A6)', () => {
    const booked = applySeatBooked(map, { flightId: FLIGHT_ID, seatIds: [id('7B')] });

    expect(
      applySeatReleased(booked, { flightId: FLIGHT_ID, seatId: id('7B'), reason: 'EXPIRED' }),
    ).toBe(booked);
  });
});
