import type { BookingConfirmationDTO, CardBrand, SeatClass } from '@skysworn/shared';

export const BOOKINGS_REPOSITORY = Symbol('BOOKINGS_REPOSITORY');

export interface BookableSeat {
  id: string;
  seatNumber: string;
  seatClass: SeatClass;
  priceModifier: number;
}

export interface BookableFlightSeats {
  flight: { id: string; basePrice: number };
  /** The requested seats that belong to the flight, in cabin order. */
  seats: BookableSeat[];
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
  /** Read without locks, before Redis (X1); `null` when the flight does not exist. */
  findBookableSeats(
    flightId: string,
    seatIds: readonly string[],
  ): Promise<BookableFlightSeats | null>;

  /**
   * One transaction (spec §3): the seats are locked with `SELECT … FOR UPDATE` ordered by id,
   * then the booking, its items and the BOOKED seats are written. Rejects with
   * SeatNotFoundError, SeatsAlreadyBookedError or PnrCollisionError, all with nothing written.
   */
  confirm(booking: NewBooking): Promise<BookingConfirmationDTO>;

  /** `null` when no booking has both the PNR and the session hash. */
  findByPnr(pnrCode: string, sessionHash: string): Promise<BookingConfirmationDTO | null>;
}
