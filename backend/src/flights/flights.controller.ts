import { Body, Controller, Get, Param, Patch, Query, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { FlightDTO, FlightSearchResponseDTO } from '@skysworn/shared';
import { parseUuidV4 } from '../common/pipes/uuid.pipe';
import { SearchFlightsQueryDto } from './dto/search-flights-query.dto';
import { UpdateFlightStatusDto } from './dto/update-flight-status.dto';
import { FlightsService } from './flights.service';
import { StatusSimulatorGuard } from './status-simulator.guard';

export const SEARCH_THROTTLE = { limit: 60, ttl: 60_000 } as const;
export const STATUS_THROTTLE = { limit: 20, ttl: 60_000 } as const;

@Controller('flights')
export class FlightsController {
  constructor(private readonly flights: FlightsService) {}

  @Get()
  @Throttle({ default: SEARCH_THROTTLE })
  search(@Query() query: SearchFlightsQueryDto): Promise<FlightSearchResponseDTO> {
    return this.flights.search(query);
  }

  @Patch(':id/status')
  @Throttle({ default: STATUS_THROTTLE })
  @UseGuards(StatusSimulatorGuard)
  updateStatus(
    @Param('id', parseUuidV4('id')) id: string,
    @Body() body: UpdateFlightStatusDto,
  ): Promise<FlightDTO> {
    return this.flights.updateStatus(id, body.status);
  }
}
