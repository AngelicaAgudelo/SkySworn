import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SeatsModule } from '../seats/seats.module';
import { Flight } from './flight.entity';
import { FlightsController } from './flights.controller';
import { FlightsRepository } from './flights.repository';
import { FlightsService } from './flights.service';

@Module({
  imports: [TypeOrmModule.forFeature([Flight]), SeatsModule],
  controllers: [FlightsController],
  providers: [FlightsRepository, FlightsService],
})
export class FlightsModule {}
