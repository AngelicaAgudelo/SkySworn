import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import type { BookingConfirmationDTO } from '@skysworn/shared';
import { RequestHeader } from '../common/http/request-header.decorator';
import { parseUuidV4 } from '../common/pipes/uuid.pipe';
import { BookingsService } from './bookings.service';
import { CreateBookingDto } from './dto/create-booking.dto';
import { parsePnrCode } from './dto/pnr-code.pipe';

@Controller('bookings')
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @RequestHeader('x-session-id', parseUuidV4('x-session-id')) sessionId: string,
    @RequestHeader('idempotency-key', parseUuidV4('idempotency-key')) idempotencyKey: string,
    @Body() body: CreateBookingDto,
  ): Promise<BookingConfirmationDTO> {
    return this.bookings.create(body, sessionId, idempotencyKey);
  }

  @Get(':pnrCode')
  findByPnr(
    @Param('pnrCode', parsePnrCode()) pnrCode: string,
    @RequestHeader('x-session-id', parseUuidV4('x-session-id')) sessionId: string,
  ): Promise<BookingConfirmationDTO> {
    return this.bookings.findByPnr(pnrCode, sessionId);
  }
}
