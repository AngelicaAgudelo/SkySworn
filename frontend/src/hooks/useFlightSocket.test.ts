import { act, renderHook } from '@testing-library/react';
import {
  FLIGHT_AVAILABILITY_CHANGED,
  FLIGHT_STATUS_CHANGED,
  FLIGHTS_SUBSCRIBE,
  type FlightStatusChangedPayload,
} from '@skysworn/shared';
import { fakeSockets, lastSocket } from '../test/fakeSocket';
import { useFlightSocket } from './useFlightSocket';

const payload: FlightStatusChangedPayload = {
  flightId: 'a',
  status: 'DELAYED',
  updatedAt: '2099-12-20T10:00:00.000Z',
};

function setup() {
  const handlers = {
    onStatusChanged: vi.fn(),
    onAvailabilityChanged: vi.fn(),
    onReconnect: vi.fn(),
  };
  const hook = renderHook((props) => useFlightSocket(props), { initialProps: handlers });
  return { handlers, hook, socket: lastSocket() };
}

const subscriptions = (socket: ReturnType<typeof lastSocket>) =>
  socket.emitted.filter(([event]) => event === FLIGHTS_SUBSCRIBE).length;

describe('useFlightSocket', () => {
  it('opens one socket against the API origin', () => {
    setup();
    expect(fakeSockets).toHaveLength(1);
    expect(lastSocket().url).toBe('http://localhost:3000');
  });

  it('subscribes to the feed on connect without asking for a re-query', () => {
    const { handlers, socket } = setup();
    expect(subscriptions(socket)).toBe(0);

    act(() => socket.serverSend('connect'));

    expect(subscriptions(socket)).toBe(1);
    expect(handlers.onReconnect).not.toHaveBeenCalled();
  });

  it('subscribes again and asks for a re-query after a lost connection', () => {
    const { handlers, socket } = setup();
    act(() => socket.serverSend('connect'));
    act(() => socket.serverSend('disconnect', 'transport close'));
    expect(handlers.onReconnect).not.toHaveBeenCalled();

    act(() => socket.serverSend('connect'));

    expect(subscriptions(socket)).toBe(2);
    expect(handlers.onReconnect).toHaveBeenCalledTimes(1);

    act(() => socket.serverSend('connect'));
    expect(handlers.onReconnect).toHaveBeenCalledTimes(1);
  });

  it('forwards status changes to the latest handler without reconnecting', () => {
    const { handlers, hook, socket } = setup();
    const next = { onStatusChanged: vi.fn(), onAvailabilityChanged: vi.fn(), onReconnect: vi.fn() };
    hook.rerender(next);

    act(() => socket.serverSend(FLIGHT_STATUS_CHANGED, payload));

    expect(fakeSockets).toHaveLength(1);
    expect(handlers.onStatusChanged).not.toHaveBeenCalled();
    expect(next.onStatusChanged).toHaveBeenCalledWith(payload);
  });

  it('forwards availability changes to the latest handler', () => {
    const { handlers, hook, socket } = setup();
    const next = { onStatusChanged: vi.fn(), onAvailabilityChanged: vi.fn(), onReconnect: vi.fn() };
    hook.rerender(next);

    act(() => socket.serverSend(FLIGHT_AVAILABILITY_CHANGED, { flightId: 'a', availableSeats: 7 }));

    expect(handlers.onAvailabilityChanged).not.toHaveBeenCalled();
    expect(next.onAvailabilityChanged).toHaveBeenCalledWith({ flightId: 'a', availableSeats: 7 });
  });

  it('disconnects and drops its listeners on unmount', () => {
    const { hook, socket } = setup();
    hook.unmount();
    expect(socket.disconnected).toBe(true);
    expect(socket.listenerCount()).toBe(0);
  });
});
