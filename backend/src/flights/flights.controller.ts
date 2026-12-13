import { Body, Controller, Get, Param, Patch, Query, UseGuards } from '@nestjs/common';
import type { FlightDTO, FlightSearchResponseDTO } from '@skysworn/shared';
import { parseUuidV4 } from '../common/pipes/uuid.pipe';
import { RouteThrottle } from '../common/security/route-throttle';
import { SearchFlightsQueryDto } from './dto/search-flights-query.dto';
import { UpdateFlightStatusDto } from './dto/update-flight-status.dto';
import { FlightsService } from './flights.service';
import { StatusSimulatorGuard } from './status-simulator.guard';

@Controller('flights')
export class FlightsController {
  constructor(private readonly flights: FlightsService) {}

  @Get()
  @RouteThrottle('search')
  search(@Query() query: SearchFlightsQueryDto): Promise<FlightSearchResponseDTO> {
    return this.flights.search(query);
  }

  @Patch(':id/status')
  @RouteThrottle('status')
  @UseGuards(StatusSimulatorGuard)
  updateStatus(
    @Param('id', parseUuidV4('id')) id: string,
    @Body() body: UpdateFlightStatusDto,
  ): Promise<FlightDTO> {
    return this.flights.updateStatus(id, body.status);
  }
}
