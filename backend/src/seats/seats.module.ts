import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RedisSeatLockAdapter } from './adapters/redis-seat-lock.adapter';
import { SEAT_LOCK_PORT } from './ports/seat-lock.port';
import { Seat } from './seat.entity';

/** Reservado para el Objetivo 2; en el Objetivo 1 solo expone el puerto de bloqueos. */
@Module({
  imports: [TypeOrmModule.forFeature([Seat])],
  providers: [{ provide: SEAT_LOCK_PORT, useClass: RedisSeatLockAdapter }],
  exports: [SEAT_LOCK_PORT],
})
export class SeatsModule {}
