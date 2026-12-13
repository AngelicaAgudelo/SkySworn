import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { BookingStatus, CardBrand } from '@skysworn/shared';
import { Flight } from '../flights/flight.entity';
import { BookingItem } from './booking-item.entity';

/** Never holds the card number or CVV (spec §2): only `cardBrand` and `cardLast4`. */
@Entity({ name: 'bookings' })
export class Booking {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'pnr_code', type: 'varchar', length: 6, unique: true })
  pnrCode: string;

  @Column({ name: 'flight_id', type: 'uuid' })
  flightId: string;

  @ManyToOne(() => Flight)
  @JoinColumn({ name: 'flight_id' })
  flight?: Flight;

  @Column({ name: 'idempotency_key', type: 'uuid', unique: true })
  idempotencyKey: string;

  /** `hashSessionId` of the buyer's `x-session-id`. */
  @Column({ name: 'session_hash', type: 'varchar', length: 64 })
  sessionHash: string;

  @Column({ name: 'contact_email', type: 'varchar', length: 254 })
  contactEmail: string;

  @Column({
    type: 'enum',
    enum: Object.values(BookingStatus),
    enumName: 'booking_status',
    default: BookingStatus.CONFIRMED,
  })
  status: BookingStatus;

  @Column({ name: 'seats_subtotal_cop', type: 'integer' })
  seatsSubtotalCop: number;

  @Column({ name: 'baggage_total_cop', type: 'integer' })
  baggageTotalCop: number;

  @Column({ name: 'total_amount_cop', type: 'integer' })
  totalAmountCop: number;

  @Column({
    name: 'card_brand',
    type: 'enum',
    enum: Object.values(CardBrand),
    enumName: 'card_brand',
  })
  cardBrand: CardBrand;

  @Column({ name: 'card_last4', type: 'char', length: 4 })
  cardLast4: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @OneToMany(() => BookingItem, (item) => item.booking, { cascade: ['insert'] })
  items: BookingItem[];
}
