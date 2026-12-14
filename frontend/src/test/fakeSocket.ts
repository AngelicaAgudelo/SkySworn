import { vi } from 'vitest';

type Listener = (...args: unknown[]) => void;

/** Stand-in for a socket.io-client Socket; the `server*` helpers play the server side. */
export class FakeSocket {
  /** Every client emit, without its acknowledgement callback. */
  readonly emitted: unknown[][] = [];
  disconnected = false;
  private readonly acks = new Map<string, Listener>();
  private readonly listeners = new Map<string, Set<Listener>>();

  constructor(
    readonly url: string,
    readonly options: unknown,
  ) {}

  on(event: string, listener: Listener): this {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event)?.add(listener);
    return this;
  }

  off(event?: string): this {
    if (event === undefined) this.listeners.clear();
    else this.listeners.delete(event);
    return this;
  }

  emit(event: string, ...args: unknown[]): this {
    const ack = args.at(-1);
    if (typeof ack === 'function') {
      this.acks.set(event, ack as Listener);
      args.pop();
    }
    this.emitted.push([event, ...args]);
    return this;
  }

  disconnect(): this {
    this.disconnected = true;
    return this;
  }

  listenerCount(): number {
    return [...this.listeners.values()].reduce((total, set) => total + set.size, 0);
  }

  serverSend(event: string, ...args: unknown[]): void {
    for (const listener of this.listeners.get(event) ?? []) listener(...args);
  }

  /** Answers the acknowledgement callback of the latest `event` the client emitted. */
  serverAck(event: string, ...args: unknown[]): void {
    const ack = this.acks.get(event);
    if (!ack) throw new Error(`No acknowledgement pending for ${event}`);
    this.acks.delete(event);
    ack(...args);
  }
}

export const fakeSockets: FakeSocket[] = [];

export const io = vi.fn((url: string, options?: unknown) => {
  const socket = new FakeSocket(url, options);
  fakeSockets.push(socket);
  return socket;
});

export function lastSocket(): FakeSocket {
  const socket = fakeSockets.at(-1);
  if (!socket) throw new Error('No socket was opened');
  return socket;
}

export function resetFakeSockets(): void {
  fakeSockets.length = 0;
  io.mockClear();
}
