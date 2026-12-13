import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Flight } from '../flights/flight.entity';
import { Seat } from '../seats/seat.entity';
import { SeatsModule } from '../seats/seats.module';
import { TypeormBookingsRepository } from './adapters/typeorm-bookings.repository';
import { BookingsController } from './bookings.controller';
import { Booking } from './booking.entity';
import { BookingItem } from './booking-item.entity';
import { BookingsService } from './bookings.service';
import { BOOKINGS_REPOSITORY } from './ports/bookings-repository.port';

@Module({
  imports: [TypeOrmModule.forFeature([Booking, BookingItem, Flight, Seat]), SeatsModule],
  controllers: [BookingsController],
  providers: [
    { provide: BOOKINGS_REPOSITORY, useClass: TypeormBookingsRepository },
    BookingsService,
  ],
})
export class BookingsModule {}
