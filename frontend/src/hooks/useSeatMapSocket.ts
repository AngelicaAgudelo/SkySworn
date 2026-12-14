import { useEffect, useLayoutEffect, useRef } from 'react';
import { io } from 'socket.io-client';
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
import { rejoinOnConnect, SOCKET_URL } from '../services/socket';

export interface SeatMapSocketHandlers {
  onSeatLocked: (payload: SeatLockedPayload) => void;
  onSeatReleased: (payload: SeatReleasedPayload) => void;
  onSeatBooked: (payload: SeatBookedPayload) => void;
  onStatusChanged: (payload: FlightStatusChangedPayload) => void;
  /** Called on every connect that follows a lost connection: events may have been missed. */
  onReconnect?: () => void;
  /**
   * `true` once the server acknowledges the room join, so every later event reaches this client;
   * `false` when the connection drops (Q13).
   */
  onConnectionChange?: (connected: boolean) => void;
}

/** One connection per seat map, in the room of `flightId` on every connect. */
export function useSeatMapSocket(flightId: string, handlers: SeatMapSocketHandlers): void {
  const handlersRef = useRef(handlers);
  // Layout effect: an event that lands right after a commit must see that commit's handlers.
  useLayoutEffect(() => {
    handlersRef.current = handlers;
  });

  useEffect(() => {
    const socket = io(SOCKET_URL);
    let closed = false;
    rejoinOnConnect(
      socket,
      () =>
        socket.emit(FLIGHT_JOIN, { flightId }, () => {
          if (!closed) handlersRef.current.onConnectionChange?.(true);
        }),
      () => handlersRef.current.onReconnect?.(),
    );
    socket.on('disconnect', () => handlersRef.current.onConnectionChange?.(false));
    socket.on(SEAT_LOCKED, (payload: SeatLockedPayload) =>
      handlersRef.current.onSeatLocked(payload),
    );
    socket.on(SEAT_RELEASED, (payload: SeatReleasedPayload) =>
      handlersRef.current.onSeatReleased(payload),
    );
    socket.on(SEAT_BOOKED, (payload: SeatBookedPayload) =>
      handlersRef.current.onSeatBooked(payload),
    );
    socket.on(FLIGHT_STATUS_CHANGED, (payload: FlightStatusChangedPayload) =>
      handlersRef.current.onStatusChanged(payload),
    );

    return () => {
      closed = true;
      socket.emit(FLIGHT_LEAVE, { flightId });
      socket.off();
      socket.disconnect();
    };
  }, [flightId]);
}
