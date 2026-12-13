import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import type { FlightSeatMapDTO, ReleaseSeatResponse, SeatDTO } from '@skysworn/shared';
import { RequestHeader } from '../common/http/request-header.decorator';
import { parseUuidV4 } from '../common/pipes/uuid.pipe';
import { RouteThrottle } from '../common/security/route-throttle';
import { LockSeatDto } from './dto/lock-seat.dto';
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

  /** 200, not 201: locking an own seat again returns the same lock (spec §4, Q9). */
  @Post(':seatId/lock')
  @HttpCode(HttpStatus.OK)
  @RouteThrottle('seatLock')
  lock(
    @Param('flightId', parseUuidV4('flightId')) flightId: string,
    @Param('seatId', parseUuidV4('seatId')) seatId: string,
    @Body() body: LockSeatDto,
  ): Promise<SeatDTO> {
    return this.seats.lock(flightId, seatId, body);
  }

  @Delete(':seatId/lock')
  @RouteThrottle('seatLock')
  release(
    @Param('flightId', parseUuidV4('flightId')) flightId: string,
    @Param('seatId', parseUuidV4('seatId')) seatId: string,
    @RequestHeader('x-session-id', parseUuidV4('x-session-id')) sessionId: string,
  ): Promise<ReleaseSeatResponse> {
    return this.seats.release(flightId, seatId, sessionId);
  }
}
