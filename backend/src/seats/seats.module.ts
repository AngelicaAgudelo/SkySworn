import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Flight } from '../flights/flight.entity';
import { RedisSeatLockAdapter } from './adapters/redis-seat-lock.adapter';
import { SEAT_LOCK_PORT } from './ports/seat-lock.port';
import { Seat } from './seat.entity';
import { SeatsController } from './seats.controller';
import { SeatsRepository } from './seats.repository';
import { SeatsService } from './seats.service';
import { SeatLockExpirationWorker } from './workers/seat-lock-expiration.worker';

@Module({
  imports: [TypeOrmModule.forFeature([Seat, Flight])],
  controllers: [SeatsController],
  providers: [
    { provide: SEAT_LOCK_PORT, useClass: RedisSeatLockAdapter },
    SeatsRepository,
    SeatsService,
    SeatLockExpirationWorker,
  ],
  exports: [SEAT_LOCK_PORT],
})
export class SeatsModule {}
