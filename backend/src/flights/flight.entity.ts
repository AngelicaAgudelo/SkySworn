import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { FlightStatus } from '@skysworn/shared';
import type { Seat } from '../seats/seat.entity';

/** `numeric` llega como string desde pg: se convierte a number al leer. */
export const numericTransformer = {
  to: (value: number) => value,
  from: (value: string | null) => (value === null ? null : Number(value)),
};

/** Tabla `flights` (spec §3). El esquema lo definen las migraciones, no la entidad. */
@Entity({ name: 'flights' })
export class Flight {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'flight_number', type: 'varchar', length: 16, unique: true })
  flightNumber: string;

  @Column({ type: 'char', length: 3 })
  origin: string;

  @Column({ type: 'char', length: 3 })
  destination: string;

  @Column({ name: 'departure_time', type: 'timestamptz' })
  departureTime: Date;

  @Column({ name: 'arrival_time', type: 'timestamptz' })
  arrivalTime: Date;

  @Column({
    name: 'base_price',
    type: 'numeric',
    precision: 12,
    scale: 2,
    transformer: numericTransformer,
  })
  basePrice: number;

  @Column({
    type: 'enum',
    enum: Object.values(FlightStatus),
    enumName: 'flight_status',
    default: FlightStatus.SCHEDULED,
  })
  status: FlightStatus;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @OneToMany('Seat', (seat: Seat) => seat.flight)
  seats?: Seat[];
}
