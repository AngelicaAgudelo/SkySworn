import type { IncomingMessage } from 'node:http';
import type { INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import type { Server, ServerOptions } from 'socket.io';

/** Same limit as the HTTP body (A1). */
const MAX_MESSAGE_BYTES = 10 * 1024;

/**
 * Browsers skip CORS on the WebSocket upgrade, so the handshake origin is checked here too:
 * only FRONTEND_ORIGIN may connect, on either transport.
 */
export class OriginRestrictedIoAdapter extends IoAdapter {
  constructor(
    app: INestApplicationContext,
    private readonly allowedOrigin: string,
  ) {
    super(app);
  }

  override createIOServer(port: number, options?: ServerOptions): Server {
    return super.createIOServer(port, {
      ...options,
      cors: { origin: this.allowedOrigin, methods: ['GET', 'POST'] },
      maxHttpBufferSize: MAX_MESSAGE_BYTES,
      allowRequest: (req: IncomingMessage, callback: (err: string | null, ok: boolean) => void) =>
        callback(null, req.headers.origin === this.allowedOrigin),
    }) as Server;
  }
}
