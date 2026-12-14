import { Body, Controller, Get, HttpStatus, Param, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { BookingConfirmationDTO } from '@skysworn/shared';
import { RequestHeader } from '../common/http/request-header.decorator';
import { parseUuidV4 } from '../common/pipes/uuid.pipe';
import { RouteThrottle } from '../common/security/route-throttle';
import { BookingsService } from './bookings.service';
import { CreateBookingDto } from './dto/create-booking.dto';
import { parsePnrCode } from './dto/pnr-code.pipe';

@Controller('bookings')
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Post()
  @RouteThrottle('booking')
  async create(
    @RequestHeader('x-session-id', parseUuidV4('x-session-id')) sessionId: string,
    @RequestHeader('idempotency-key', parseUuidV4('idempotency-key')) idempotencyKey: string,
    @Body() body: CreateBookingDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<BookingConfirmationDTO> {
    const { booking, created } = await this.bookings.create(body, sessionId, idempotencyKey);
    response.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return booking;
  }

  @Get(':pnrCode')
  findByPnr(
    @Param('pnrCode', parsePnrCode()) pnrCode: string,
    @RequestHeader('x-session-id', parseUuidV4('x-session-id')) sessionId: string,
  ): Promise<BookingConfirmationDTO> {
    return this.bookings.findByPnr(pnrCode, sessionId);
  }
}
