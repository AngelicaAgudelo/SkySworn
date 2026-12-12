import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RedisSeatLockAdapter } from './adapters/redis-seat-lock.adapter';
import { SEAT_LOCK_PORT } from './ports/seat-lock.port';
import { Seat } from './seat.entity';

@Module({
  imports: [TypeOrmModule.forFeature([Seat])],
  providers: [{ provide: SEAT_LOCK_PORT, useClass: RedisSeatLockAdapter }],
  exports: [SEAT_LOCK_PORT],
})
export class SeatsModule {}
