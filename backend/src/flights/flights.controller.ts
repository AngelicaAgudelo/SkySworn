import { Controller, Get, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { FlightSearchResponseDTO } from '@skysworn/shared';
import { SearchFlightsQueryDto } from './dto/search-flights-query.dto';
import { FlightsService } from './flights.service';

/** Límite de búsqueda por IP (supuesto A1). */
export const SEARCH_THROTTLE = { limit: 60, ttl: 60_000 } as const;

@Controller('flights')
export class FlightsController {
  constructor(private readonly flights: FlightsService) {}

  @Get()
  @Throttle({ default: SEARCH_THROTTLE })
  search(@Query() query: SearchFlightsQueryDto): Promise<FlightSearchResponseDTO> {
    return this.flights.search(query);
  }
}
