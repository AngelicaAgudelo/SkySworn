import { act, renderHook } from '@testing-library/react';
import {
  FLIGHT_JOIN,
  FLIGHT_LEAVE,
  FLIGHT_STATUS_CHANGED,
  SEAT_BOOKED,
  SEAT_LOCKED,
  SEAT_RELEASED,
  type FlightStatusChangedPayload,
  type SeatBookedPayload,
  type SeatLockedPayload,
  type SeatReleasedPayload,
} from '@skysworn/shared';
import { fakeSockets, lastSocket, type FakeSocket } from '../test/fakeSocket';
import { useSeatMapSocket, type SeatMapSocketHandlers } from './useSeatMapSocket';

const FLIGHT_A = '11111111-1111-4111-8111-111111111111';
const FLIGHT_B = '33333333-3333-4333-8333-333333333333';

const locked: SeatLockedPayload = {
  flightId: FLIGHT_A,
  seatId: 's1',
  lockedBy: 'f'.repeat(64),
  lockExpiresAt: '2099-12-20T10:05:00.000Z',
};
const released: SeatReleasedPayload = { flightId: FLIGHT_A, seatId: 's1', reason: 'MANUAL' };
const booked: SeatBookedPayload = { flightId: FLIGHT_A, seatIds: ['s1', 's2'] };
const statusChanged: FlightStatusChangedPayload = {
  flightId: FLIGHT_A,
  status: 'CANCELLED',
  updatedAt: '2099-12-20T10:00:00.000Z',
};

function handlers(): SeatMapSocketHandlers {
  return {
    onSeatLocked: vi.fn(),
    onSeatReleased: vi.fn(),
    onSeatBooked: vi.fn(),
    onStatusChanged: vi.fn(),
    onReconnect: vi.fn(),
  };
}

function setup(flightId = FLIGHT_A, initial: SeatMapSocketHandlers = handlers()) {
  const hook = renderHook(
    ({ id, h }: { id: string; h: SeatMapSocketHandlers }) => useSeatMapSocket(id, h),
    { initialProps: { id: flightId, h: initial } },
  );
  return { handlers: initial, hook, socket: lastSocket() };
}

const sent = (socket: FakeSocket, event: string) =>
  socket.emitted.filter(([name]) => name === event).map(([, payload]) => payload);

describe('useSeatMapSocket', () => {
  it('opens one socket against the API origin', () => {
    setup();
    expect(fakeSockets).toHaveLength(1);
    expect(lastSocket().url).toBe('http://localhost:3000');
  });

  it('joins the flight room on connect without asking for a re-query', () => {
    const { handlers: h, socket } = setup();
    expect(sent(socket, FLIGHT_JOIN)).toEqual([]);

    act(() => socket.serverSend('connect'));

    expect(sent(socket, FLIGHT_JOIN)).toEqual([{ flightId: FLIGHT_A }]);
    expect(h.onReconnect).not.toHaveBeenCalled();
  });

  it('joins again and asks for a re-query after a lost connection', () => {
    const { handlers: h, socket } = setup();
    act(() => socket.serverSend('connect'));
    act(() => socket.serverSend('disconnect', 'transport close'));
    expect(h.onReconnect).not.toHaveBeenCalled();

    act(() => socket.serverSend('connect'));

    expect(sent(socket, FLIGHT_JOIN)).toEqual([{ flightId: FLIGHT_A }, { flightId: FLIGHT_A }]);
    expect(h.onReconnect).toHaveBeenCalledTimes(1);

    act(() => socket.serverSend('connect'));
    expect(h.onReconnect).toHaveBeenCalledTimes(1);
  });

  it('reports the connection once the server acknowledges the join, and its loss on disconnect', () => {
    const onConnectionChange = vi.fn();
    const { socket } = setup(FLIGHT_A, { ...handlers(), onConnectionChange });

    act(() => socket.serverSend('connect'));
    expect(onConnectionChange).not.toHaveBeenCalled();
    act(() => socket.serverAck(FLIGHT_JOIN, true));
    expect(onConnectionChange).toHaveBeenLastCalledWith(true);

    act(() => socket.serverSend('disconnect', 'transport close'));
    expect(onConnectionChange).toHaveBeenLastCalledWith(false);

    act(() => socket.serverSend('connect'));
    act(() => socket.serverAck(FLIGHT_JOIN, true));
    expect(onConnectionChange.mock.calls).toEqual([[true], [false], [true]]);
  });

  it('still reports the connection when the server rejects the join', () => {
    const onConnectionChange = vi.fn();
    const { socket } = setup(FLIGHT_A, { ...handlers(), onConnectionChange });
    act(() => socket.serverSend('connect'));
    act(() => socket.serverAck(FLIGHT_JOIN, false));
    expect(onConnectionChange).toHaveBeenCalledWith(true);
  });

  it('reports nothing once unmounted, even for a late acknowledgement', () => {
    const onConnectionChange = vi.fn();
    const { hook, socket } = setup(FLIGHT_A, { ...handlers(), onConnectionChange });
    act(() => socket.serverSend('connect'));
    hook.unmount();
    socket.serverAck(FLIGHT_JOIN, true);
    expect(onConnectionChange).not.toHaveBeenCalled();
  });

  it('works without the optional connection and reconnect handlers', () => {
    const { onReconnect: _unused, ...required } = handlers();
    const { socket } = setup(FLIGHT_A, required);
    act(() => socket.serverSend('connect'));
    act(() => socket.serverAck(FLIGHT_JOIN, true));
    act(() => socket.serverSend('disconnect', 'transport close'));
    act(() => socket.serverSend('connect'));
    expect(sent(socket, FLIGHT_JOIN)).toHaveLength(2);
  });

  it('forwards seat and status events to the latest handlers without reconnecting', () => {
    const { handlers: first, hook, socket } = setup();
    const latest = handlers();
    hook.rerender({ id: FLIGHT_A, h: latest });

    act(() => {
      socket.serverSend(SEAT_LOCKED, locked);
      socket.serverSend(SEAT_RELEASED, released);
      socket.serverSend(SEAT_BOOKED, booked);
      socket.serverSend(FLIGHT_STATUS_CHANGED, statusChanged);
    });

    expect(fakeSockets).toHaveLength(1);
    expect(first.onSeatLocked).not.toHaveBeenCalled();
    expect(latest.onSeatLocked).toHaveBeenCalledWith(locked);
    expect(latest.onSeatReleased).toHaveBeenCalledWith(released);
    expect(first.onSeatBooked).not.toHaveBeenCalled();
    expect(latest.onSeatBooked).toHaveBeenCalledWith(booked);
    expect(latest.onStatusChanged).toHaveBeenCalledWith(statusChanged);
  });

  it('leaves the room, disconnects and drops its listeners on unmount', () => {
    const { hook, socket } = setup();
    act(() => socket.serverSend('connect'));

    hook.unmount();

    expect(sent(socket, FLIGHT_LEAVE)).toEqual([{ flightId: FLIGHT_A }]);
    expect(socket.disconnected).toBe(true);
    expect(socket.listenerCount()).toBe(0);
  });

  it('moves to a new socket joined to the new flight when the flight changes', () => {
    const { handlers: h, hook, socket: first } = setup();
    act(() => first.serverSend('connect'));

    hook.rerender({ id: FLIGHT_B, h });
    const second = lastSocket();
    act(() => second.serverSend('connect'));

    expect(sent(first, FLIGHT_LEAVE)).toEqual([{ flightId: FLIGHT_A }]);
    expect(first.disconnected).toBe(true);
    expect(fakeSockets).toHaveLength(2);
    expect(sent(second, FLIGHT_JOIN)).toEqual([{ flightId: FLIGHT_B }]);
    expect(h.onReconnect).not.toHaveBeenCalled();
  });
});
