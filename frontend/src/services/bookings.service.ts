import type { BookingConfirmationDTO, CreateBookingRequest } from '@skysworn/shared';
import { apiRequest } from './api.client';

export interface BookingHeaders {
  /** Secret: travels in a header only, never in the URL (Q2 of HU2). */
  sessionId: string;
  /** UUID v4, one per checkout visit (Q11). */
  idempotencyKey: string;
}

export function createBooking(
  body: CreateBookingRequest,
  { sessionId, idempotencyKey }: BookingHeaders,
): Promise<BookingConfirmationDTO> {
  return apiRequest<BookingConfirmationDTO>('/bookings', {
    method: 'POST',
    headers: { 'x-session-id': sessionId, 'idempotency-key': idempotencyKey },
    body,
  });
}

export function getBookingByPnr(
  pnrCode: string,
  sessionId: string,
  signal?: AbortSignal,
): Promise<BookingConfirmationDTO> {
  return apiRequest<BookingConfirmationDTO>(`/bookings/${encodeURIComponent(pnrCode)}`, {
    headers: { 'x-session-id': sessionId },
    signal,
  });
}
