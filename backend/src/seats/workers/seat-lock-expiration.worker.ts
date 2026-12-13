import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { SEAT_RELEASED, SeatReleaseReason, type SeatReleasedPayload } from '@skysworn/shared';
import type { EnvironmentVariables } from '../../common/config/env.validation';
import { SEAT_LOCK_PORT, type SeatLockPort } from '../ports/seat-lock.port';

const BATCH_SIZE = 100;
/** Caps one sweep at 5000 locks; whatever is left waits for the next one. */
const MAX_BATCHES_PER_SWEEP = 50;

/**
 * Releases expired seat locks (spec §3): every SEAT_LOCK_SWEEP_INTERVAL_MS it claims the
 * expired entries of `locks:expirations` and emits `seat.released` (EXPIRED) for each one. The
 * realtime gateway and the availability listener take it from there.
 *
 * A plain interval instead of `@nestjs/schedule`, so the period comes from the environment and
 * the timer is cleared on shutdown (D3). A failed sweep is logged and retried on the next
 * tick: it never rejects, so Redis being down cannot crash the process (D4).
 */
@Injectable()
export class SeatLockExpirationWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(SeatLockExpirationWorker.name);
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;
  private failing = false;

  constructor(
    @Inject(SEAT_LOCK_PORT) private readonly seatLocks: SeatLockPort,
    private readonly events: EventEmitter2,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  onApplicationBootstrap(): void {
    const interval = this.config.get('SEAT_LOCK_SWEEP_INTERVAL_MS', { infer: true });
    this.timer = setInterval(() => void this.tick(), interval);
  }

  async onModuleDestroy(): Promise<void> {
    clearInterval(this.timer);
    this.timer = undefined;
    await this.running;
  }

  /** One sweep at a time: a tick that finds the previous sweep still running does nothing. */
  tick(): Promise<void> {
    if (this.running) return Promise.resolve();
    this.running = this.sweepSafely().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  /** Claims and announces expired locks, batch by batch; resolves with how many it released. */
  async sweep(): Promise<number> {
    let released = 0;
    for (let batch = 0; batch < MAX_BATCHES_PER_SWEEP; batch += 1) {
      const { claimed, hasMore } = await this.seatLocks.claimExpiredLocks(BATCH_SIZE);
      for (const { flightId, seatId } of claimed) {
        this.announce({ flightId, seatId, reason: SeatReleaseReason.EXPIRED });
      }
      released += claimed.length;
      if (!hasMore) break;
    }
    return released;
  }

  private async sweepSafely(): Promise<void> {
    try {
      await this.sweep();
      if (this.failing) this.logger.log('Releasing expired seat locks again');
      this.failing = false;
    } catch (error) {
      // One warning per outage, not one every few seconds.
      if (!this.failing) {
        this.logger.warn(`Could not release expired seat locks: ${String(error)}`);
      }
      this.failing = true;
    }
  }

  /** A claimed lock is gone from Redis: a failing listener must not hide the other events. */
  private announce(payload: SeatReleasedPayload): void {
    try {
      this.events.emit(SEAT_RELEASED, payload);
    } catch (error) {
      this.logger.error(`A seat.released listener failed: ${String(error)}`);
    }
  }
}
