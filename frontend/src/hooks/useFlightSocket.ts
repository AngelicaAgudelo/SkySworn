import { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import {
  FLIGHT_STATUS_CHANGED,
  FLIGHTS_SUBSCRIBE,
  type FlightStatusChangedPayload,
} from '@skysworn/shared';
import { API_BASE_URL } from '../services/api.client';

export interface FlightSocketHandlers {
  onStatusChanged: (payload: FlightStatusChangedPayload) => void;
  /** Called on every connect that follows a lost connection, never on the first one. */
  onReconnect: () => void;
}

/** Socket.io serves from the API origin, outside the /api prefix. */
const SOCKET_URL = new URL(API_BASE_URL, window.location.origin).origin;

/** One connection per mounted view, subscribed to the flights feed on every connect. */
export function useFlightSocket(handlers: FlightSocketHandlers): void {
  const handlersRef = useRef(handlers);
  useEffect(() => {
    handlersRef.current = handlers;
  });

  useEffect(() => {
    const socket = io(SOCKET_URL);
    let connectionLost = false;

    socket.on('connect', () => {
      // Rooms belong to the server-side socket, so every new connection has to join again.
      socket.emit(FLIGHTS_SUBSCRIBE);
      if (!connectionLost) return;
      connectionLost = false;
      handlersRef.current.onReconnect();
    });
    socket.on('disconnect', () => {
      connectionLost = true;
    });
    socket.on(FLIGHT_STATUS_CHANGED, (payload: FlightStatusChangedPayload) =>
      handlersRef.current.onStatusChanged(payload),
    );

    return () => {
      socket.off();
      socket.disconnect();
    };
  }, []);
}
