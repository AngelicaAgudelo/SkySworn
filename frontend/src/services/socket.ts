import type { Socket } from 'socket.io-client';
import { API_BASE_URL } from './api.client';

/** Socket.io serves from the API origin, outside the /api prefix. */
export const SOCKET_URL = new URL(API_BASE_URL, window.location.origin).origin;

/**
 * Rooms belong to the server-side socket, so `join` runs on every connect. `onReconnect` runs
 * on every connect that follows a lost connection, never on the first one.
 */
export function rejoinOnConnect(socket: Socket, join: () => void, onReconnect: () => void): void {
  let connectionLost = false;
  socket.on('connect', () => {
    join();
    if (!connectionLost) return;
    connectionLost = false;
    onReconnect();
  });
  socket.on('disconnect', () => {
    connectionLost = true;
  });
}
