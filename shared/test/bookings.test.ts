import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  BookingStatus,
  CardBrand,
  MAX_EXTRA_BAGGAGE,
  PNR_ALPHABET,
  PNR_LENGTH,
  SEAT_BOOKED,
  SeatClass,
  seatPrice,
  type BookingConfirmationDTO,
  type BookingFlightSummaryDTO,
  type BookingItemDTO,
  type BookingPassengerInput,
  type CreateBookingRequest,
  type PaymentInput,
  type SeatBookedPayload,
} from '../src';

describe('shared/types — booking enums (HU3 spec §2)', () => {
  it('CardBrand exposes exactly VISA, MASTERCARD, AMEX and OTHER', () => {
    expect(CardBrand).toEqual({
      VISA: 'VISA',
      MASTERCARD: 'MASTERCARD',
      AMEX: 'AMEX',
      OTHER: 'OTHER',
    });
    expect(Object.isFrozen(CardBrand)).toBe(true);
    expectTypeOf<CardBrand>().toEqualTypeOf<'VISA' | 'MASTERCARD' | 'AMEX' | 'OTHER'>();
  });

  it('BookingStatus exposes only CONFIRMED', () => {
    expect(BookingStatus).toEqual({ CONFIRMED: 'CONFIRMED' });
    expect(Object.isFrozen(BookingStatus)).toBe(true);
    expectTypeOf<BookingStatus>().toEqualTypeOf<'CONFIRMED'>();
  });

  it('a passenger adds at most 2 extra bags (spec §3)', () => {
    expect(MAX_EXTRA_BAGGAGE).toBe(2);
  });
});

describe('shared/types — PNR alphabet (spec §3)', () => {
  it('is 6 characters long', () => {
    expect(PNR_LENGTH).toBe(6);
  });

  it('has A–Z and 2–9 without the ambiguous 0, O, 1 and I', () => {
    expect(PNR_ALPHABET).toBe('ABCDEFGHJKLMNPQRSTUVWXYZ23456789');
    for (const ambiguous of ['0', 'O', '1', 'I']) {
      expect(PNR_ALPHABET).not.toContain(ambiguous);
    }
    expect(new Set(PNR_ALPHABET).size).toBe(PNR_ALPHABET.length);
  });
});

describe('seatPrice (A4)', () => {
  it('multiplies the base fare by the seat modifier', () => {
    expect(seatPrice(250_000, 1)).toBe(250_000);
    expect(seatPrice(250_000, 1.8)).toBe(450_000);
  });

  it('rounds each seat to whole COP, half up', () => {
    expect(seatPrice(100_001, 1.5)).toBe(150_002);
    expect(seatPrice(100_003, 1.8)).toBe(180_005);
    expect(seatPrice(333_333, 1.3)).toBe(433_333);
  });
});

describe('shared/types — booking contracts (spec §4, A3)', () => {
  it('BookingPassengerInput is one passenger per seat', () => {
    expectTypeOf<BookingPassengerInput>().toEqualTypeOf<{
      seatId: string;
      fullName: string;
      documentNumber: string;
      extraBaggageCount: number;
    }>();
  });

  it('PaymentInput carries the simulated card', () => {
    expectTypeOf<PaymentInput>().toEqualTypeOf<{
      cardHolder: string;
      cardNumber: string;
      expiry: string;
      cvv: string;
    }>();
  });

  it('CreateBookingRequest carries no client totals', () => {
    expectTypeOf<CreateBookingRequest>().toEqualTypeOf<{
      flightId: string;
      contactEmail: string;
      passengers: BookingPassengerInput[];
      payment: PaymentInput;
    }>();
  });

  it('BookingFlightSummaryDTO is the flight part of the ticket', () => {
    expectTypeOf<BookingFlightSummaryDTO>().toEqualTypeOf<{
      flightId: string;
      flightNumber: string;
      origin: string;
      destination: string;
      departureTime: string;
      arrivalTime: string;
    }>();
  });

  it('BookingItemDTO never returns the passenger document', () => {
    expectTypeOf<BookingItemDTO>().toEqualTypeOf<{
      seatId: string;
      seatNumber: string;
      seatClass: SeatClass;
      passengerFullName: string;
      seatPriceCop: number;
      extraBaggageCount: number;
      baggageFeeCop: number;
    }>();
  });

  it('BookingConfirmationDTO exposes only the masked card', () => {
    expectTypeOf<BookingConfirmationDTO>().toEqualTypeOf<{
      id: string;
      pnrCode: string;
      status: BookingStatus;
      flight: BookingFlightSummaryDTO;
      items: BookingItemDTO[];
      seatsSubtotalCop: number;
      baggageTotalCop: number;
      totalAmountCop: number;
      cardBrand: CardBrand;
      cardLast4: string;
      createdAt: string;
    }>();
  });
});

describe('shared/events — seat.booked (spec §4)', () => {
  it('has the exact event name', () => {
    expect(SEAT_BOOKED).toBe('seat.booked');
    expectTypeOf(SEAT_BOOKED).toEqualTypeOf<'seat.booked'>();
  });

  it('carries the flight and every booked seat', () => {
    expectTypeOf<SeatBookedPayload>().toEqualTypeOf<{ flightId: string; seatIds: string[] }>();
  });
});
