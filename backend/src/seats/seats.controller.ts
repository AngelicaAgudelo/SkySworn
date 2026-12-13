import { Controller, Get, Param } from '@nestjs/common';
import type { FlightSeatMapDTO } from '@skysworn/shared';
import { parseUuidV4 } from '../common/pipes/uuid.pipe';
import { SeatsService } from './seats.service';

@Controller('flights/:flightId/seats')
export class SeatsController {
  constructor(private readonly seats: SeatsService) {}

  @Get()
  getSeatMap(
    @Param('flightId', parseUuidV4('flightId')) flightId: string,
  ): Promise<FlightSeatMapDTO> {
    return this.seats.getSeatMap(flightId);
  }
}
