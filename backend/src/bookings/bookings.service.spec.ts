import { ConflictException, Logger, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { EventEmitter2 } from '@nestjs/event-emitter';
import {
  BookingStatus,
  CardBrand,
  FLIGHT_STATUS_CHANGED,
  FlightStatus,
  hashSessionId,
  SEAT_BOOKED,
  SeatClass,
  type BookingConfirmationDTO,
} from '@skysworn/shared';
import type { EnvironmentVariables } from '../common/config/env.validation';
import type { SeatLockPort } from '../seats/ports/seat-lock.port';
import { SeatLockUnavailableError } from '../seats/seat-lock.errors';
import {
  FlightNotBookableError,
  IdempotencyKeyCollisionError,
  IdempotencyKeyConflictError,
  PnrCollisionError,
  SeatNotFoundError,
  SeatsNotHeldError,
} from './booking.errors';
import { BookingsService, PNR_MAX_ATTEMPTS } from './bookings.service';
import type { CreateBookingDto } from './dto/create-booking.dto';
import type {
  BookableFlightSeats,
  BookingsRepositoryPort,
  NewBooking,
} from './ports/bookings-repository.port';

const FLIGHT_ID = '11111111-1111-4111-8111-111111111111';
const SESSION_ID = '33333333-3333-4333-8333-333333333333';
const IDEMPOTENCY_KEY = '44444444-4444-4444-8444-444444444444';
const SEAT_1A = '22222222-2222-4222-8222-000000000001';
const SEAT_4C = '22222222-2222-4222-8222-000000000002';
const FEE = 120_000;

const bookable: BookableFlightSeats = {
  flight: { id: FLIGHT_ID, basePrice: 319_000, status: FlightStatus.SCHEDULED },
  // Cabin order, as the repository returns them.
  seats: [
    { id: SEAT_1A, seatNumber: '1A', seatClass: SeatClass.BUSINESS, priceModifier: 1.8 },
    { id: SEAT_4C, seatNumber: '4C', seatClass: SeatClass.ECONOMY, priceModifier: 1.15 },
  ],
};

function request(overrides: Partial<CreateBookingDto> = {}): CreateBookingDto {
  return {
    flightId: FLIGHT_ID,
    contactEmail: 'ana@example.com',
    // Request order differs from cabin order on purpose.
    passengers: [
      { seatId: SEAT_4C, fullName: 'Luis Gómez', documentNumber: 'CC67890', extraBaggageCount: 2 },
      { seatId: SEAT_1A, fullName: 'Ana Pérez', documentNumber: 'CC12345', extraBaggageCount: 1 },
    ],
    payment: {
      cardHolder: 'Ana Pérez',
      cardNumber: '4242 4242 4242 4242',
      expiry: '12/30',
      cvv: '123',
    },
    ...overrides,
  } as CreateBookingDto;
}

function confirmation(booking: NewBooking): BookingConfirmationDTO {
  return {
    id: 'booking-id',
    pnrCode: booking.pnrCode,
    status: BookingStatus.CONFIRMED,
    flight: {
      flightId: FLIGHT_ID,
      flightNumber: 'SK011',
      origin: 'BOG',
      destination: 'MDE',
      departureTime: '2030-01-11T19:45:00.000Z',
      arrivalTime: '2030-01-11T20:40:00.000Z',
    },
    items: [],
    seatsSubtotalCop: booking.seatsSubtotalCop,
    baggageTotalCop: booking.baggageTotalCop,
    totalAmountCop: booking.totalAmountCop,
    cardBrand: booking.cardBrand,
    cardLast4: booking.cardLast4,
    createdAt: '2030-01-01T00:00:00.000Z',
  };
}

function setup() {
  const repository: jest.Mocked<BookingsRepositoryPort> = {
    findByIdempotencyKey: jest.fn().mockResolvedValue(null),
    findBookableSeats: jest.fn().mockResolvedValue(bookable),
    confirm: jest.fn((booking: NewBooking) =>
      Promise.resolve({ booking: confirmation(booking), created: true, soldOutAt: null }),
    ),
    findByPnr: jest.fn(),
  };
  const seatLocks = {
    verifyOwnership: jest.fn().mockResolvedValue([]),
    releaseBookedLocks: jest.fn().mockResolvedValue(undefined),
  } as unknown as jest.Mocked<SeatLockPort>;
  const config = {
    get: jest.fn((key: keyof EnvironmentVariables) => {
      if (key === 'EXTRA_BAGGAGE_FEE_COP') return FEE;
      throw new Error(`Unexpected config key ${key}`);
    }),
  } as unknown as ConfigService<EnvironmentVariables, true>;
  const events = { emit: jest.fn() } as unknown as jest.Mocked<EventEmitter2>;
  const service = new BookingsService(repository, seatLocks, config, events);
  return { service, repository, seatLocks, events };
}

describe('BookingsService.create', () => {
  let warn: jest.SpyInstance;

  beforeEach(() => {
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('prices every seat and bag on the server and persists only the card brand and last 4', async () => {
    const { service, repository } = setup();

    await service.create(request(), SESSION_ID, IDEMPOTENCY_KEY);

    const booking = repository.confirm.mock.calls[0][0];
    // 319000 × 1.8 = 574200; 319000 × 1.15 = 366850; 3 bags × 120000.
    expect(booking).toMatchObject({
      flightId: FLIGHT_ID,
      idempotencyKey: IDEMPOTENCY_KEY,
      sessionHash: await hashSessionId(SESSION_ID),
      contactEmail: 'ana@example.com',
      seatsSubtotalCop: 941_050,
      baggageTotalCop: 360_000,
      totalAmountCop: 1_301_050,
      cardBrand: CardBrand.VISA,
      cardLast4: '4242',
    });
    expect(booking.items).toEqual([
      {
        seatId: SEAT_4C,
        passengerFullName: 'Luis Gómez',
        passengerDocument: 'CC67890',
        seatPriceCop: 366_850,
        extraBaggageCount: 2,
        baggageFeeCop: 240_000,
      },
      {
        seatId: SEAT_1A,
        passengerFullName: 'Ana Pérez',
        passengerDocument: 'CC12345',
        seatPriceCop: 574_200,
        extraBaggageCount: 1,
        baggageFeeCop: 120_000,
      },
    ]);
    const serialized = JSON.stringify(booking);
    expect(serialized).not.toContain('4242 4242 4242 4242');
    expect(serialized).not.toContain('"123"');
    expect(serialized).not.toContain(SESSION_ID);
  });

  it('rounds each seat to whole pesos before adding them up', async () => {
    const { service, repository } = setup();
    repository.findBookableSeats.mockResolvedValue({
      flight: { id: FLIGHT_ID, basePrice: 100_001, status: FlightStatus.SCHEDULED },
      seats: [
        { id: SEAT_1A, seatNumber: '1A', seatClass: SeatClass.ECONOMY, priceModifier: 1.15 },
        { id: SEAT_4C, seatNumber: '4C', seatClass: SeatClass.ECONOMY, priceModifier: 1.15 },
      ],
    });

    await service.create(request(), SESSION_ID, IDEMPOTENCY_KEY);

    // 100001 × 1.15 = 115001.15 → 115001 each.
    expect(repository.confirm.mock.calls[0][0].seatsSubtotalCop).toBe(230_002);
  });

  it('returns the confirmation and releases the booked locks after the commit', async () => {
    const { service, repository, seatLocks } = setup();

    const result = await service.create(request(), SESSION_ID, IDEMPOTENCY_KEY);

    expect(result.created).toBe(true);
    expect(result.booking.pnrCode).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(seatLocks.verifyOwnership).toHaveBeenCalledWith(FLIGHT_ID, SESSION_ID, [
      SEAT_4C,
      SEAT_1A,
    ]);
    expect(seatLocks.releaseBookedLocks).toHaveBeenCalledWith(FLIGHT_ID, SESSION_ID, [
      SEAT_4C,
      SEAT_1A,
    ]);
    expect(repository.confirm.mock.invocationCallOrder[0]).toBeLessThan(
      seatLocks.releaseBookedLocks.mock.invocationCallOrder[0],
    );
  });

  it('answers 404 for an unknown flight before touching Redis (X1)', async () => {
    const { service, repository, seatLocks } = setup();
    repository.findBookableSeats.mockResolvedValue(null);

    await expect(service.create(request(), SESSION_ID, IDEMPOTENCY_KEY)).rejects.toThrow(
      NotFoundException,
    );
    expect(seatLocks.verifyOwnership).not.toHaveBeenCalled();
    expect(repository.confirm).not.toHaveBeenCalled();
  });

  it('answers 404 when a seat does not exist on the flight (X1)', async () => {
    const { service, repository, seatLocks } = setup();
    repository.findBookableSeats.mockResolvedValue({ ...bookable, seats: [bookable.seats[0]] });

    await expect(service.create(request(), SESSION_ID, IDEMPOTENCY_KEY)).rejects.toThrow(
      SeatNotFoundError,
    );
    expect(seatLocks.verifyOwnership).not.toHaveBeenCalled();
  });

  it('answers 409 with the lost seat numbers in cabin order, without writing (A1, X2)', async () => {
    const { service, repository, seatLocks } = setup();
    seatLocks.verifyOwnership.mockResolvedValue([SEAT_4C, SEAT_1A]);

    const error = await service.create(request(), SESSION_ID, IDEMPOTENCY_KEY).catch((e) => e);

    expect(error).toBeInstanceOf(SeatsNotHeldError);
    expect(error).toBeInstanceOf(ConflictException);
    expect(error.getResponse()).toMatchObject({
      errors: [
        { field: 'seatIds', message: '1A' },
        { field: 'seatIds', message: '4C' },
      ],
    });
    expect(repository.confirm).not.toHaveBeenCalled();
    expect(seatLocks.releaseBookedLocks).not.toHaveBeenCalled();
  });

  it(`retries the whole transaction with a new PNR: ${PNR_MAX_ATTEMPTS - 1} collisions still book (X4)`, async () => {
    const { service, repository } = setup();
    for (let i = 0; i < PNR_MAX_ATTEMPTS - 1; i += 1) {
      repository.confirm.mockRejectedValueOnce(new PnrCollisionError());
    }

    const result = await service.create(request(), SESSION_ID, IDEMPOTENCY_KEY);

    expect(repository.confirm).toHaveBeenCalledTimes(PNR_MAX_ATTEMPTS);
    expect(result.booking.pnrCode).toBe(
      repository.confirm.mock.calls[PNR_MAX_ATTEMPTS - 1][0].pnrCode,
    );
  });

  it(`gives up with a controlled error after ${PNR_MAX_ATTEMPTS} collisions`, async () => {
    const { service, repository, seatLocks } = setup();
    repository.confirm.mockRejectedValue(new PnrCollisionError());

    const error = await service.create(request(), SESSION_ID, IDEMPOTENCY_KEY).catch((e) => e);

    expect(repository.confirm).toHaveBeenCalledTimes(PNR_MAX_ATTEMPTS);
    expect(error).not.toBeInstanceOf(PnrCollisionError);
    expect(error.getStatus()).toBe(500);
    expect(seatLocks.releaseBookedLocks).not.toHaveBeenCalled();
  });

  it('does not retry any other failure of the transaction', async () => {
    const { service, repository } = setup();
    const conflict = new ConflictException('booked');
    repository.confirm.mockRejectedValue(conflict);

    await expect(service.create(request(), SESSION_ID, IDEMPOTENCY_KEY)).rejects.toBe(conflict);
    expect(repository.confirm).toHaveBeenCalledTimes(1);
  });

  it('keeps the booking when the post-commit cleanup fails, with a warn free of secrets', async () => {
    const { service, seatLocks } = setup();
    seatLocks.releaseBookedLocks.mockRejectedValue(
      new SeatLockUnavailableError(new Error('connect ECONNREFUSED')),
    );

    const result = await service.create(request(), SESSION_ID, IDEMPOTENCY_KEY);

    expect(result.booking.status).toBe(BookingStatus.CONFIRMED);
    expect(warn).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).not.toContain(SESSION_ID);
    expect(logged).not.toContain('4242');
    expect(logged).not.toContain('CC12345');
  });

  it('returns the existing booking without touching Redis on an idempotent replay (Q2 step 1)', async () => {
    const { service, repository, seatLocks } = setup();
    const existing = confirmation({
      pnrCode: 'ABC234',
      flightId: FLIGHT_ID,
      idempotencyKey: IDEMPOTENCY_KEY,
      sessionHash: await hashSessionId(SESSION_ID),
      contactEmail: 'ana@example.com',
      seatsSubtotalCop: 941_050,
      baggageTotalCop: 360_000,
      totalAmountCop: 1_301_050,
      cardBrand: CardBrand.VISA,
      cardLast4: '4242',
      items: [],
    });
    repository.findByIdempotencyKey.mockResolvedValue({
      booking: existing,
      sessionHash: await hashSessionId(SESSION_ID),
    });

    const result = await service.create(request(), SESSION_ID, IDEMPOTENCY_KEY);

    expect(result).toEqual({ booking: existing, created: false });
    expect(repository.findBookableSeats).not.toHaveBeenCalled();
    expect(seatLocks.verifyOwnership).not.toHaveBeenCalled();
    expect(repository.confirm).not.toHaveBeenCalled();
    expect(seatLocks.releaseBookedLocks).not.toHaveBeenCalled();
  });

  it('answers 409 when the idempotency key belongs to another session', async () => {
    const { service, repository, seatLocks } = setup();
    const existing = confirmation({
      pnrCode: 'ABC234',
      flightId: FLIGHT_ID,
      idempotencyKey: IDEMPOTENCY_KEY,
      sessionHash: await hashSessionId('99999999-9999-4999-8999-999999999999'),
      contactEmail: 'ana@example.com',
      seatsSubtotalCop: 941_050,
      baggageTotalCop: 360_000,
      totalAmountCop: 1_301_050,
      cardBrand: CardBrand.VISA,
      cardLast4: '4242',
      items: [],
    });
    repository.findByIdempotencyKey.mockResolvedValue({
      booking: existing,
      sessionHash: await hashSessionId('99999999-9999-4999-8999-999999999999'),
    });

    await expect(service.create(request(), SESSION_ID, IDEMPOTENCY_KEY)).rejects.toThrow(
      IdempotencyKeyConflictError,
    );
    expect(seatLocks.verifyOwnership).not.toHaveBeenCalled();
    expect(repository.confirm).not.toHaveBeenCalled();
  });

  it('skips Redis lock cleanup when the transaction returns an existing idempotent booking', async () => {
    const { service, repository, seatLocks } = setup();
    const existing = confirmation({
      pnrCode: 'ABC234',
      flightId: FLIGHT_ID,
      idempotencyKey: IDEMPOTENCY_KEY,
      sessionHash: await hashSessionId(SESSION_ID),
      contactEmail: 'ana@example.com',
      seatsSubtotalCop: 941_050,
      baggageTotalCop: 360_000,
      totalAmountCop: 1_301_050,
      cardBrand: CardBrand.VISA,
      cardLast4: '4242',
      items: [],
    });
    repository.confirm.mockResolvedValue({ booking: existing, created: false, soldOutAt: null });

    const result = await service.create(request(), SESSION_ID, IDEMPOTENCY_KEY);

    expect(result).toEqual({ booking: existing, created: false });
    expect(seatLocks.releaseBookedLocks).not.toHaveBeenCalled();
  });

  it('re-reads the booking when confirm hits an idempotency key unique violation (Q2)', async () => {
    const { service, repository, seatLocks } = setup();
    const sessionHash = await hashSessionId(SESSION_ID);
    const existing = confirmation({
      pnrCode: 'ABC234',
      flightId: FLIGHT_ID,
      idempotencyKey: IDEMPOTENCY_KEY,
      sessionHash,
      contactEmail: 'ana@example.com',
      seatsSubtotalCop: 941_050,
      baggageTotalCop: 360_000,
      totalAmountCop: 1_301_050,
      cardBrand: CardBrand.VISA,
      cardLast4: '4242',
      items: [],
    });
    repository.confirm.mockRejectedValueOnce(new IdempotencyKeyCollisionError());
    repository.findByIdempotencyKey
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ booking: existing, sessionHash });

    const result = await service.create(request(), SESSION_ID, IDEMPOTENCY_KEY);

    expect(result).toEqual({ booking: existing, created: false });
    expect(seatLocks.releaseBookedLocks).not.toHaveBeenCalled();
  });

  it.each([FlightStatus.CANCELLED, FlightStatus.SOLD_OUT])(
    'answers 409 before Redis when the flight is %s',
    async (status) => {
      const { service, repository, seatLocks } = setup();
      repository.findBookableSeats.mockResolvedValue({
        ...bookable,
        flight: { ...bookable.flight, status },
      });

      await expect(service.create(request(), SESSION_ID, IDEMPOTENCY_KEY)).rejects.toThrow(
        FlightNotBookableError,
      );
      expect(seatLocks.verifyOwnership).not.toHaveBeenCalled();
      expect(repository.confirm).not.toHaveBeenCalled();
    },
  );

  it('propagates 503 SeatLockUnavailableError when Redis fails before the transaction', async () => {
    const { service, repository, seatLocks } = setup();
    seatLocks.verifyOwnership.mockRejectedValue(
      new SeatLockUnavailableError(new Error('connect ECONNREFUSED')),
    );

    await expect(service.create(request(), SESSION_ID, IDEMPOTENCY_KEY)).rejects.toThrow(
      SeatLockUnavailableError,
    );
    expect(repository.confirm).not.toHaveBeenCalled();
  });
});

describe('BookingsService.create real-time events (S4)', () => {
  const SOLD_OUT_AT = '2030-01-11T12:00:00.000Z';

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('emits seat.booked with the purchased seats after the Redis cleanup (A5)', async () => {
    const { service, seatLocks, events } = setup();

    await service.create(request(), SESSION_ID, IDEMPOTENCY_KEY);

    expect(events.emit).toHaveBeenCalledTimes(1);
    expect(events.emit).toHaveBeenCalledWith(SEAT_BOOKED, {
      flightId: FLIGHT_ID,
      seatIds: [SEAT_4C, SEAT_1A],
    });
    expect(seatLocks.releaseBookedLocks.mock.invocationCallOrder[0]).toBeLessThan(
      events.emit.mock.invocationCallOrder[0],
    );
  });

  it('still emits seat.booked when the post-commit cleanup fails (spec §3)', async () => {
    const { service, seatLocks, events } = setup();
    seatLocks.releaseBookedLocks.mockRejectedValue(
      new SeatLockUnavailableError(new Error('connect ECONNREFUSED')),
    );

    await service.create(request(), SESSION_ID, IDEMPOTENCY_KEY);

    expect(events.emit).toHaveBeenCalledWith(SEAT_BOOKED, {
      flightId: FLIGHT_ID,
      seatIds: [SEAT_4C, SEAT_1A],
    });
  });

  it('emits flight.status_changed SOLD_OUT after seat.booked when the purchase sold the flight out (Q3, K7)', async () => {
    const { service, repository, events } = setup();
    repository.confirm.mockImplementation((booking: NewBooking) =>
      Promise.resolve({ booking: confirmation(booking), created: true, soldOutAt: SOLD_OUT_AT }),
    );

    await service.create(request(), SESSION_ID, IDEMPOTENCY_KEY);

    expect(events.emit.mock.calls).toEqual([
      [SEAT_BOOKED, { flightId: FLIGHT_ID, seatIds: [SEAT_4C, SEAT_1A] }],
      [
        FLIGHT_STATUS_CHANGED,
        { flightId: FLIGHT_ID, status: FlightStatus.SOLD_OUT, updatedAt: SOLD_OUT_AT },
      ],
    ]);
  });

  it('emits nothing on an idempotent replay found before the transaction', async () => {
    const { service, repository, events } = setup();
    repository.findByIdempotencyKey.mockResolvedValue({
      booking: { pnrCode: 'ABC234' } as BookingConfirmationDTO,
      sessionHash: await hashSessionId(SESSION_ID),
    });

    await service.create(request(), SESSION_ID, IDEMPOTENCY_KEY);

    expect(events.emit).not.toHaveBeenCalled();
  });

  it('emits nothing when the transaction resolves to an existing booking', async () => {
    const { service, repository, events } = setup();
    repository.confirm.mockResolvedValue({
      booking: { pnrCode: 'ABC234' } as BookingConfirmationDTO,
      created: false,
      soldOutAt: null,
    });

    await service.create(request(), SESSION_ID, IDEMPOTENCY_KEY);

    expect(events.emit).not.toHaveBeenCalled();
  });

  it('emits nothing when the purchase is rejected', async () => {
    const { service, seatLocks, events } = setup();
    seatLocks.verifyOwnership.mockResolvedValue([SEAT_1A]);

    await expect(service.create(request(), SESSION_ID, IDEMPOTENCY_KEY)).rejects.toThrow(
      SeatsNotHeldError,
    );
    expect(events.emit).not.toHaveBeenCalled();
  });
});

describe('BookingsService.findByPnr', () => {
  it('looks the booking up by PNR and the hash of the session', async () => {
    const { service, repository } = setup();
    const found = { pnrCode: 'ABC234' } as BookingConfirmationDTO;
    repository.findByPnr.mockResolvedValue(found);

    await expect(service.findByPnr('ABC234', SESSION_ID)).resolves.toBe(found);
    expect(repository.findByPnr).toHaveBeenCalledWith('ABC234', await hashSessionId(SESSION_ID));
  });

  it('answers the same 404 for an unknown PNR and for a PNR of another session', async () => {
    const { service, repository } = setup();
    repository.findByPnr.mockResolvedValue(null);

    const error = await service.findByPnr('ABC234', SESSION_ID).catch((e) => e);
    expect(error).toBeInstanceOf(NotFoundException);
    expect(error.getResponse()).toMatchObject({ message: 'Reserva no encontrada' });
  });
});
