import { OnEvent } from '@nestjs/event-emitter';
import {
  ConnectedSocket,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import {
  FLIGHT_STATUS_CHANGED,
  FLIGHTS_FEED_ROOM,
  FLIGHTS_SUBSCRIBE,
  FLIGHTS_UNSUBSCRIBE,
  type FlightStatusChangedPayload,
} from '@skysworn/shared';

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

  @OnEvent(FLIGHT_STATUS_CHANGED)
  broadcastStatusChange(payload: FlightStatusChangedPayload): void {
    const { flightId, status, updatedAt } = payload;
    this.server.to(FLIGHTS_FEED_ROOM).emit(FLIGHT_STATUS_CHANGED, { flightId, status, updatedAt });
  }
}
