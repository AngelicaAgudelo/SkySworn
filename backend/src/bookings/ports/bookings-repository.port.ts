import type { BookingConfirmationDTO, CardBrand, FlightStatus, SeatClass } from '@skysworn/shared';

export const BOOKINGS_REPOSITORY = Symbol('BOOKINGS_REPOSITORY');

export interface BookableSeat {
  id: string;
  seatNumber: string;
  seatClass: SeatClass;
  priceModifier: number;
}

export interface BookableFlightSeats {
  flight: { id: string; basePrice: number; status: FlightStatus };
  /** The requested seats that belong to the flight, in cabin order. */
  seats: BookableSeat[];
}

export interface StoredBooking {
  booking: BookingConfirmationDTO;
  sessionHash: string;
}

export interface ConfirmBookingResult {
  booking: BookingConfirmationDTO;
  created: boolean;
  /** ISO 8601 `updated_at` of the flight when this purchase sold it out (Q3), else `null`. */
  soldOutAt: string | null;
}

export interface NewBookingItem {
  seatId: string;
  passengerFullName: string;
  passengerDocument: string;
  seatPriceCop: number;
  extraBaggageCount: number;
  baggageFeeCop: number;
}

/** Already priced and with its PNR; holds no card number, CVV or raw session id. */
export interface NewBooking {
  pnrCode: string;
  flightId: string;
  idempotencyKey: string;
  sessionHash: string;
  contactEmail: string;
  seatsSubtotalCop: number;
  baggageTotalCop: number;
  totalAmountCop: number;
  cardBrand: CardBrand;
  cardLast4: string;
  items: NewBookingItem[];
}

export interface BookingsRepositoryPort {
  findByIdempotencyKey(idempotencyKey: string): Promise<StoredBooking | null>;

  /** Read without locks, before Redis (X1); `null` when the flight does not exist. */
  findBookableSeats(
    flightId: string,
    seatIds: readonly string[],
  ): Promise<BookableFlightSeats | null>;

  /**
   * One transaction (spec §3): locks the flight and seats with `SELECT … FOR UPDATE` in fixed
   * order, re-checks idempotency, validates flight status and seats, and writes the booking.
   */
  confirm(booking: NewBooking): Promise<ConfirmBookingResult>;

  /** `null` when no booking has both the PNR and the session hash. */
  findByPnr(pnrCode: string, sessionHash: string): Promise<BookingConfirmationDTO | null>;
}
