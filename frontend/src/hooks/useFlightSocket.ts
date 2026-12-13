import { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import {
  FLIGHT_AVAILABILITY_CHANGED,
  FLIGHT_STATUS_CHANGED,
  FLIGHTS_SUBSCRIBE,
  type FlightAvailabilityChangedPayload,
  type FlightStatusChangedPayload,
} from '@skysworn/shared';
import { rejoinOnConnect, SOCKET_URL } from '../services/socket';

export interface FlightSocketHandlers {
  onStatusChanged: (payload: FlightStatusChangedPayload) => void;
  onAvailabilityChanged: (payload: FlightAvailabilityChangedPayload) => void;
  /** Called on every connect that follows a lost connection, never on the first one. */
  onReconnect: () => void;
}

/** One connection per mounted view, subscribed to the flights feed on every connect. */
export function useFlightSocket(handlers: FlightSocketHandlers): void {
  const handlersRef = useRef(handlers);
  useEffect(() => {
    handlersRef.current = handlers;
  });

  useEffect(() => {
    const socket = io(SOCKET_URL);
    rejoinOnConnect(
      socket,
      () => socket.emit(FLIGHTS_SUBSCRIBE),
      () => handlersRef.current.onReconnect(),
    );
    socket.on(FLIGHT_STATUS_CHANGED, (payload: FlightStatusChangedPayload) =>
      handlersRef.current.onStatusChanged(payload),
    );
    socket.on(FLIGHT_AVAILABILITY_CHANGED, (payload: FlightAvailabilityChangedPayload) =>
      handlersRef.current.onAvailabilityChanged(payload),
    );

    return () => {
      socket.off();
      socket.disconnect();
    };
  }, []);
}
