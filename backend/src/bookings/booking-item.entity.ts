import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Seat } from '../seats/seat.entity';
import { Booking } from './booking.entity';

/** One passenger and seat; `seat_id` is UNIQUE, the last guard against double booking. */
@Entity({ name: 'booking_items' })
export class BookingItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'booking_id', type: 'uuid' })
  bookingId: string;

  @ManyToOne(() => Booking, (booking) => booking.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'booking_id' })
  booking?: Booking;

  @Column({ name: 'seat_id', type: 'uuid', unique: true })
  seatId: string;

  @ManyToOne(() => Seat)
  @JoinColumn({ name: 'seat_id' })
  seat?: Seat;

  @Column({ name: 'passenger_full_name', type: 'varchar', length: 80 })
  passengerFullName: string;

  @Column({ name: 'passenger_document', type: 'varchar', length: 20 })
  passengerDocument: string;

  @Column({ name: 'seat_price_cop', type: 'integer' })
  seatPriceCop: number;

  @Column({ name: 'extra_baggage_count', type: 'smallint', default: 0 })
  extraBaggageCount: number;

  @Column({ name: 'baggage_fee_cop', type: 'integer', default: 0 })
  baggageFeeCop: number;
}
