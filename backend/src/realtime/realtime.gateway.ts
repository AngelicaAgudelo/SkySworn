import { OnEvent } from '@nestjs/event-emitter';
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { isUUID } from 'class-validator';
import type { Server, Socket } from 'socket.io';
import {
  FLIGHT_AVAILABILITY_CHANGED,
  FLIGHT_JOIN,
  FLIGHT_LEAVE,
  FLIGHT_STATUS_CHANGED,
  flightRoom,
  FLIGHTS_FEED_ROOM,
  FLIGHTS_SUBSCRIBE,
  FLIGHTS_UNSUBSCRIBE,
  SEAT_BOOKED,
  SEAT_LOCKED,
  SEAT_RELEASED,
  type FlightAvailabilityChangedPayload,
  type FlightStatusChangedPayload,
  type SeatBookedPayload,
  type SeatLockedPayload,
  type SeatReleasedPayload,
} from '@skysworn/shared';

const FLIGHT_ROOM_PREFIX = flightRoom('');

/** The flightId of a `flight.join` / `flight.leave` payload, or `null` unless it is a UUID v4. */
function requestedFlightId(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null;
  const { flightId } = body as { flightId?: unknown };
  return typeof flightId === 'string' && isUUID(flightId, '4') ? flightId : null;
}

/** CORS and the origin check live in OriginRestrictedIoAdapter (they need the runtime config). */
@WebSocketGateway()
export class RealtimeGateway {
  @WebSocketServer()
  private readonly server: Server;

  @SubscribeMessage(FLIGHTS_SUBSCRIBE)
  async subscribe(@ConnectedSocket() client: Socket): Promise<true> {
    await client.join(FLIGHTS_FEED_ROOM);
    return true;
  }

  @SubscribeMessage(FLIGHTS_UNSUBSCRIBE)
  async unsubscribe(@ConnectedSocket() client: Socket): Promise<true> {
    await client.leave(FLIGHTS_FEED_ROOM);
    return true;
  }

  /** A socket is in at most one flight room, so a client cannot pile up rooms in memory. */
  @SubscribeMessage(FLIGHT_JOIN)
  async joinFlight(@ConnectedSocket() client: Socket, @MessageBody() body: unknown) {
    const flightId = requestedFlightId(body);
    if (!flightId) return false;
    const room = flightRoom(flightId);
    const previous = [...client.rooms].filter(
      (r) => r.startsWith(FLIGHT_ROOM_PREFIX) && r !== room,
    );
    await Promise.all(previous.map((r) => client.leave(r)));
    await client.join(room);
    return true;
  }

  @SubscribeMessage(FLIGHT_LEAVE)
  async leaveFlight(@ConnectedSocket() client: Socket, @MessageBody() body: unknown) {
    const flightId = requestedFlightId(body);
    if (!flightId) return false;
    await client.leave(flightRoom(flightId));
    return true;
  }

  /** Both rooms in one call: a socket in the two of them gets the event once. */
  @OnEvent(FLIGHT_STATUS_CHANGED)
  broadcastStatusChange(payload: FlightStatusChangedPayload): void {
    const { flightId, status, updatedAt } = payload;
    this.server
      .to([FLIGHTS_FEED_ROOM, flightRoom(flightId)])
      .emit(FLIGHT_STATUS_CHANGED, { flightId, status, updatedAt });
  }

  @OnEvent(SEAT_LOCKED)
  broadcastSeatLocked(payload: SeatLockedPayload): void {
    const { flightId, seatId, lockedBy, lockExpiresAt } = payload;
    this.server
      .to(flightRoom(flightId))
      .emit(SEAT_LOCKED, { flightId, seatId, lockedBy, lockExpiresAt });
  }

  @OnEvent(SEAT_RELEASED)
  broadcastSeatReleased(payload: SeatReleasedPayload): void {
    const { flightId, seatId, reason } = payload;
    this.server.to(flightRoom(flightId)).emit(SEAT_RELEASED, { flightId, seatId, reason });
  }

  @OnEvent(SEAT_BOOKED)
  broadcastSeatBooked(payload: SeatBookedPayload): void {
    const { flightId, seatIds } = payload;
    this.server.to(flightRoom(flightId)).emit(SEAT_BOOKED, { flightId, seatIds });
  }

  @OnEvent(FLIGHT_AVAILABILITY_CHANGED)
  broadcastAvailability(payload: FlightAvailabilityChangedPayload): void {
    const { flightId, availableSeats } = payload;
    this.server
      .to(FLIGHTS_FEED_ROOM)
      .emit(FLIGHT_AVAILABILITY_CHANGED, { flightId, availableSeats });
  }
}
