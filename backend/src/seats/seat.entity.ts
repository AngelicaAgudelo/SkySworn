import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  VersionColumn,
} from 'typeorm';
import { SeatClass, SeatStatus } from '@skysworn/shared';
import { Flight, numericTransformer } from '../flights/flight.entity';

/** LOCKED is never persisted: temporary locks live in Redis (spec §2). */
export type PersistedSeatStatus = Exclude<SeatStatus, typeof SeatStatus.LOCKED>;
export const PERSISTED_SEAT_STATUSES: readonly PersistedSeatStatus[] = Object.freeze([
  SeatStatus.AVAILABLE,
  SeatStatus.BOOKED,
]);

@Entity({ name: 'seats' })
@Unique('uq_seats_flight_seat_number', ['flightId', 'seatNumber'])
export class Seat {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'flight_id', type: 'uuid' })
  flightId: string;

  @ManyToOne(() => Flight, (flight) => flight.seats, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'flight_id' })
  flight?: Flight;

  @Column({ name: 'seat_number', type: 'varchar', length: 4 })
  seatNumber: string;

  @Column({ name: 'row_number', type: 'smallint' })
  rowNumber: number;

  @Column({ name: 'column_letter', type: 'char', length: 1 })
  columnLetter: string;

  @Column({
    name: 'seat_class',
    type: 'enum',
    enum: Object.values(SeatClass),
    enumName: 'seat_class',
  })
  seatClass: SeatClass;

  @Column({
    name: 'price_modifier',
    type: 'numeric',
    precision: 5,
    scale: 2,
    default: 1,
    transformer: numericTransformer,
  })
  priceModifier: number;

  @Column({
    type: 'enum',
    enum: PERSISTED_SEAT_STATUSES,
    enumName: 'seat_status',
    default: SeatStatus.AVAILABLE,
  })
  status: PersistedSeatStatus;

  /** Optimistic locking for bookings (Objective 3). */
  @VersionColumn()
  version: number;
}
