import { Inject, Injectable, Logger } from '@nestjs/common';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import {
  FLIGHT_AVAILABILITY_CHANGED,
  SEAT_BOOKED,
  SEAT_LOCKED,
  SEAT_RELEASED,
  type FlightAvailabilityChangedPayload,
  type SeatBookedPayload,
  type SeatLockedPayload,
  type SeatReleasedPayload,
} from '@skysworn/shared';
import { SEAT_LOCK_PORT, type SeatLockPort } from '../seats/ports/seat-lock.port';
import { availableSeats } from './flights.mapper';
import { FlightsRepository } from './flights.repository';

/**
 * Turns every lock change, whoever caused it (a request or the expiration worker), and every
 * purchase into the flight's new seat count for the flights feed (A1).
 */
@Injectable()
export class FlightAvailabilityListener {
  private readonly logger = new Logger(FlightAvailabilityListener.name);

  constructor(
    private readonly repository: FlightsRepository,
    @Inject(SEAT_LOCK_PORT) private readonly seatLocks: SeatLockPort,
    private readonly events: EventEmitter2,
  ) {}

  @OnEvent(SEAT_LOCKED)
  onSeatLocked({ flightId }: SeatLockedPayload): Promise<void> {
    return this.publish(flightId);
  }

  @OnEvent(SEAT_RELEASED)
  onSeatReleased({ flightId }: SeatReleasedPayload): Promise<void> {
    return this.publish(flightId);
  }

  @OnEvent(SEAT_BOOKED)
  onSeatBooked({ flightId }: SeatBookedPayload): Promise<void> {
    return this.publish(flightId);
  }

  /** Best effort: the lock change already happened, so a failed count is logged, not thrown. */
  private async publish(flightId: string): Promise<void> {
    try {
      const [counts, locks] = await Promise.all([
        this.repository.countSeats(flightId),
        this.seatLocks.countActiveLocks([flightId]),
      ]);
      const payload: FlightAvailabilityChangedPayload = {
        flightId,
        availableSeats: availableSeats(counts, locks.get(flightId) ?? 0),
      };
      this.events.emit(FLIGHT_AVAILABILITY_CHANGED, payload);
    } catch (error) {
      this.logger.warn(
        `Could not publish the availability of flight ${flightId}: ${String(error)}`,
      );
    }
  }
}
