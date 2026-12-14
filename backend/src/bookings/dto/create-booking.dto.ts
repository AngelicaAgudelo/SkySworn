import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsObject,
  IsUUID,
  registerDecorator,
  ValidateNested,
  type ValidationOptions,
} from 'class-validator';
import {
  contactEmailError,
  documentNumberError,
  fullNameError,
  MAX_EXTRA_BAGGAGE,
  MAX_PASSENGERS,
  MIN_PASSENGERS,
  normalizeContactEmail,
  normalizeDocumentNumber,
  normalizeFullName,
  type BookingPassengerInput,
  type CreateBookingRequest,
  type PaymentInput,
} from '@skysworn/shared';
import { NormalizeWith, SatisfiesRule } from '../../common/validation/validators';
import { IsCardCvv, IsCardExpiry, IsCardHolder, IsCardNumber } from '../payment.validator';

const UUID_V4 = { message: 'Debe ser un UUID v4' };
const PASSENGER_COUNT = {
  message: `Debe tener entre ${MIN_PASSENGERS} y ${MAX_PASSENGERS} pasajeros`,
};

function IsExtraBaggageCount(options?: ValidationOptions): PropertyDecorator {
  return (target, propertyName) =>
    registerDecorator({
      name: 'isExtraBaggageCount',
      target: target.constructor,
      propertyName: propertyName as string,
      options: { message: `Debe ser un número entero entre 0 y ${MAX_EXTRA_BAGGAGE}`, ...options },
      validator: {
        validate: (value: unknown) =>
          Number.isInteger(value) &&
          (value as number) >= 0 &&
          (value as number) <= MAX_EXTRA_BAGGAGE,
      },
    });
}

/** One passenger per seat: a repeated `seatId` would book the same seat twice. */
function HasDistinctSeats(options?: ValidationOptions): PropertyDecorator {
  return (target, propertyName) =>
    registerDecorator({
      name: 'hasDistinctSeats',
      target: target.constructor,
      propertyName: propertyName as string,
      options: { message: 'Cada pasajero debe tener un asiento distinto', ...options },
      validator: {
        validate: (value: unknown) => {
          if (!Array.isArray(value)) return true;
          const seatIds = value.map((p) => (p as Partial<BookingPassengerInput> | null)?.seatId);
          return new Set(seatIds).size === seatIds.length;
        },
      },
    });
}

export class BookingPassengerDto implements BookingPassengerInput {
  @IsUUID('4', UUID_V4)
  seatId: string;

  @NormalizeWith(normalizeFullName)
  @SatisfiesRule(fullNameError)
  fullName: string;

  @NormalizeWith(normalizeDocumentNumber)
  @SatisfiesRule(documentNumberError)
  documentNumber: string;

  @IsExtraBaggageCount()
  extraBaggageCount: number;
}

/** Validated, never stored: only `cardSummary` of it reaches the database (spec §6). */
export class PaymentDto implements PaymentInput {
  @NormalizeWith(normalizeFullName)
  @IsCardHolder()
  cardHolder: string;

  @IsCardNumber()
  cardNumber: string;

  @IsCardExpiry()
  expiry: string;

  @IsCardCvv()
  cvv: string;
}

/** Q8 sanitization happens here, so the service and the database get normalized values. */
export class CreateBookingDto implements CreateBookingRequest {
  @IsUUID('4', UUID_V4)
  flightId: string;

  @NormalizeWith(normalizeContactEmail)
  @SatisfiesRule(contactEmailError)
  contactEmail: string;

  @IsArray(PASSENGER_COUNT)
  @ArrayMinSize(MIN_PASSENGERS, PASSENGER_COUNT)
  @ArrayMaxSize(MAX_PASSENGERS, PASSENGER_COUNT)
  @HasDistinctSeats()
  @ValidateNested({ each: true })
  @Type(() => BookingPassengerDto)
  passengers: BookingPassengerDto[];

  @IsObject({ message: 'Ingresa los datos de pago' })
  @ValidateNested()
  @Type(() => PaymentDto)
  payment: PaymentDto;
}
