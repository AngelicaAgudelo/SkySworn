import { BadRequestException } from '@nestjs/common';
import type { ApiErrorResponse, CreateBookingRequest } from '@skysworn/shared';
import { createValidationPipe } from '../../common/pipes/validation.pipe';
import { CreateBookingDto } from './create-booking.dto';

const metadata = { type: 'body' as const, metatype: CreateBookingDto, data: '' };
const FLIGHT_ID = '0f8e3b1c-6a2d-4c55-9e7a-2b1f4d6c8a90';
const SEAT_A = '22222222-2222-4222-8222-000000000001';
const SEAT_B = '22222222-2222-4222-8222-000000000002';
// Bogotá is UTC-5 all year: 2026-12-01T05:00Z is midnight of December 1st there.
const FIRST_SECOND_OF_DECEMBER = new Date('2026-12-01T05:00:00Z');

function validBody(): CreateBookingRequest {
  return {
    flightId: FLIGHT_ID,
    contactEmail: 'ana@example.com',
    passengers: [
      { seatId: SEAT_A, fullName: 'Ana Pérez', documentNumber: 'CC12345', extraBaggageCount: 1 },
    ],
    payment: {
      cardHolder: 'Ana Pérez',
      cardNumber: '4242424242424242',
      expiry: '12/26',
      cvv: '123',
    },
  };
}

function transform(body: unknown): Promise<CreateBookingDto> {
  return createValidationPipe().transform(body, metadata) as Promise<CreateBookingDto>;
}

async function errors(body: unknown): Promise<ApiErrorResponse['errors']> {
  try {
    await transform(body);
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestException);
    return ((error as BadRequestException).getResponse() as ApiErrorResponse).errors;
  }
  throw new Error('Expected a BadRequestException');
}

function withPassenger(overrides: object): object {
  const body = validBody();
  return { ...body, passengers: [{ ...body.passengers[0], ...overrides }] };
}

function withPayment(overrides: object): object {
  const body = validBody();
  return { ...body, payment: { ...body.payment, ...overrides } };
}

describe('CreateBookingDto', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: FIRST_SECOND_OF_DECEMBER, doNotFake: ['nextTick', 'setImmediate'] });
  });
  afterEach(() => jest.useRealTimers());

  it('accepts a valid request', async () => {
    const dto = await transform(validBody());
    expect(dto).toBeInstanceOf(CreateBookingDto);
    expect(dto.passengers).toHaveLength(1);
  });

  it('normalizes the name, the document and the email like the checkout form (Q8)', async () => {
    const dto = await transform({
      ...withPassenger({ fullName: '  Ana   María  Pérez ', documentNumber: ' cc12345 ' }),
      contactEmail: '  Ana@Example.COM ',
    });
    expect(dto.passengers[0].fullName).toBe('Ana María Pérez');
    expect(dto.passengers[0].documentNumber).toBe('CC12345');
    expect(dto.contactEmail).toBe('ana@example.com');
  });

  it('accepts a grouped card number, an AMEX with a 4-digit CVV and up to 6 passengers', async () => {
    await expect(
      transform(withPayment({ cardNumber: '4242 4242 4242 4242' })),
    ).resolves.toBeTruthy();
    await expect(
      transform(withPayment({ cardNumber: '378282246310005', cvv: '1234' })),
    ).resolves.toBeTruthy();
    const passengers = Array.from({ length: 6 }, (_, i) => ({
      ...validBody().passengers[0],
      seatId: `22222222-2222-4222-8222-00000000001${i}`,
    }));
    await expect(transform({ ...validBody(), passengers })).resolves.toBeTruthy();
  });

  it.each([
    ['an expired card', { expiry: '11/26' }, 'payment.expiry', 'La tarjeta está vencida'],
    ['a bad expiry format', { expiry: '1/27' }, 'payment.expiry', 'Usa el formato MM/AA'],
    [
      'a Luhn failure',
      { cardNumber: '4242424242424241' },
      'payment.cardNumber',
      'Número de tarjeta inválido',
    ],
    ['a short number', { cardNumber: '4242' }, 'payment.cardNumber', 'Número de tarjeta inválido'],
    ['a 4-digit CVV on VISA', { cvv: '1234' }, 'payment.cvv', 'El CVV tiene 3 dígitos'],
    [
      'a 3-digit CVV on AMEX',
      { cardNumber: '378282246310005', cvv: '123' },
      'payment.cvv',
      'El CVV tiene 4 dígitos',
    ],
    [
      'a one-letter holder',
      { cardHolder: 'J' },
      'payment.cardHolder',
      'Usa de 2 a 60 letras, como aparece en la tarjeta',
    ],
    [
      'a numeric card number',
      { cardNumber: 4242424242424242 },
      'payment.cardNumber',
      'Debe ser texto',
    ],
  ])('rejects %s (Q7)', async (_case, payment, field, message) => {
    expect(await errors(withPayment(payment))).toEqual([{ field, message }]);
  });

  it.each([
    [
      'a name with digits',
      { fullName: 'Ana 2' },
      'passengers.0.fullName',
      "Usa solo letras, espacios, ' y -",
    ],
    [
      'a short name',
      { fullName: 'Al' },
      'passengers.0.fullName',
      'Debe tener entre 3 y 80 caracteres',
    ],
    [
      'a document with symbols',
      { documentNumber: 'CC-123' },
      'passengers.0.documentNumber',
      'Usa de 5 a 20 letras o números, sin espacios ni símbolos',
    ],
    [
      '3 extra bags',
      { extraBaggageCount: 3 },
      'passengers.0.extraBaggageCount',
      'Debe ser un número entero entre 0 y 2',
    ],
    [
      '-1 extra bags',
      { extraBaggageCount: -1 },
      'passengers.0.extraBaggageCount',
      'Debe ser un número entero entre 0 y 2',
    ],
    [
      '1.5 extra bags',
      { extraBaggageCount: 1.5 },
      'passengers.0.extraBaggageCount',
      'Debe ser un número entero entre 0 y 2',
    ],
    [
      'bags as text',
      { extraBaggageCount: '1' },
      'passengers.0.extraBaggageCount',
      'Debe ser un número entero entre 0 y 2',
    ],
    [
      'a seatId that is not a UUID v4',
      { seatId: 'abc' },
      'passengers.0.seatId',
      'Debe ser un UUID v4',
    ],
  ])('rejects %s (Q8)', async (_case, passenger, field, message) => {
    expect(await errors(withPassenger(passenger))).toEqual([{ field, message }]);
  });

  it('rejects an invalid email', async () => {
    expect(await errors({ ...validBody(), contactEmail: 'ana@' })).toEqual([
      { field: 'contactEmail', message: 'Ingresa un correo válido' },
    ]);
  });

  it('rejects a flightId that is not a UUID v4', async () => {
    expect(
      await errors({ ...validBody(), flightId: 'a8098c1a-f86e-11da-bd1a-00112444be1e' }),
    ).toEqual([{ field: 'flightId', message: 'Debe ser un UUID v4' }]);
  });

  it.each([0, 7])('rejects %i passengers', async (count) => {
    const passengers = Array.from({ length: count }, (_, i) => ({
      ...validBody().passengers[0],
      seatId: `22222222-2222-4222-8222-00000000002${i}`,
    }));
    expect(await errors({ ...validBody(), passengers })).toEqual([
      { field: 'passengers', message: 'Debe tener entre 1 y 6 pasajeros' },
    ]);
  });

  it('rejects a repeated seatId', async () => {
    const passenger = validBody().passengers[0];
    expect(
      await errors({
        ...validBody(),
        passengers: [passenger, { ...passenger, fullName: 'Luis Gómez' }],
      }),
    ).toEqual([{ field: 'passengers', message: 'Cada pasajero debe tener un asiento distinto' }]);
  });

  it('accepts two passengers on different seats', async () => {
    const passenger = validBody().passengers[0];
    await expect(
      transform({ ...validBody(), passengers: [passenger, { ...passenger, seatId: SEAT_B }] }),
    ).resolves.toBeTruthy();
  });

  it('rejects client-sent totals and any property outside the contract', async () => {
    expect(await errors({ ...validBody(), totalAmountCop: 1 })).toEqual([
      { field: 'totalAmountCop', message: 'Campo no permitido' },
    ]);
    expect(await errors(withPassenger({ seatPriceCop: 1 }))).toEqual([
      { field: 'passengers.0.seatPriceCop', message: 'Campo no permitido' },
    ]);
    expect(await errors(withPayment({ cardBrand: 'VISA' }))).toEqual([
      { field: 'payment.cardBrand', message: 'Campo no permitido' },
    ]);
  });

  it('rejects a missing payment and a payment that is not an object', async () => {
    const { payment: _payment, ...withoutPayment } = validBody();
    expect((await errors(withoutPayment)).map((e) => e.field)).toContain('payment');
    expect((await errors({ ...validBody(), payment: 'card' })).map((e) => e.field)).toContain(
      'payment',
    );
  });
});
