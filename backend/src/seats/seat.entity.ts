import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  VersionColumn,
} from 'typeorm';
import { Flight, numericTransformer } from '../flights/flight.entity';

export const SeatClass = Object.freeze({ ECONOMY: 'ECONOMY', BUSINESS: 'BUSINESS' } as const);
export type SeatClass = (typeof SeatClass)[keyof typeof SeatClass];

/** Solo estados persistentes: los bloqueos temporales viven en Redis (spec §3). */
export const SeatStatus = Object.freeze({ AVAILABLE: 'AVAILABLE', BOOKED: 'BOOKED' } as const);
export type SeatStatus = (typeof SeatStatus)[keyof typeof SeatStatus];

/** Tabla `seats` (spec §3). En el Objetivo 1 solo se usa para calcular la capacidad. */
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
    enum: Object.values(SeatStatus),
    enumName: 'seat_status',
    default: SeatStatus.AVAILABLE,
  })
  status: SeatStatus;

  /** Bloqueo optimista para la reserva (Objetivo 3). */
  @VersionColumn()
  version: number;
}
