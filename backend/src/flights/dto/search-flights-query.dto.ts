import { IsDefined, IsIn, IsString, Matches, ValidateIf } from 'class-validator';
import { DEFAULT_PASSENGERS, TripType, type FlightSearchQuery } from '@skysworn/shared';
import {
  IsAbsentUnless,
  IsCalendarDate,
  IsDifferentFrom,
  IsNotBeforeDate,
  IsNotBeforeTodayUtc,
  IsPassengerCount,
  NormalizeIata,
  ParsePassengers,
} from '../../common/validation/validators';

const IATA = /^[A-Z]{3}$/;
const IATA_MESSAGE = 'Debe ser un código IATA de 3 letras (A-Z)';
const REQUIRED = 'Campo obligatorio';

export class SearchFlightsQueryDto implements FlightSearchQuery {
  @IsDefined({ message: REQUIRED })
  @IsIn(Object.values(TripType), { message: 'Debe ser ONE_WAY o ROUND_TRIP' })
  tripType: TripType;

  @NormalizeIata()
  @IsDefined({ message: REQUIRED })
  @IsString({ message: IATA_MESSAGE })
  @Matches(IATA, { message: IATA_MESSAGE })
  origin: string;

  @NormalizeIata()
  @IsDefined({ message: REQUIRED })
  @IsString({ message: IATA_MESSAGE })
  @Matches(IATA, { message: IATA_MESSAGE })
  @IsDifferentFrom('origin', { message: 'El destino debe ser distinto del origen' })
  destination: string;

  @IsDefined({ message: REQUIRED })
  @IsCalendarDate()
  @IsNotBeforeTodayUtc()
  departureDate: string;

  /** Required in ROUND_TRIP, forbidden (even empty) in ONE_WAY. */
  @ValidateIf(
    (dto: SearchFlightsQueryDto) =>
      dto.returnDate !== undefined || dto.tripType === TripType.ROUND_TRIP,
  )
  @IsAbsentUnless((dto: SearchFlightsQueryDto) => dto.tripType === TripType.ROUND_TRIP, {
    message: 'No se permite returnDate en un viaje solo ida (ONE_WAY)',
  })
  @IsDefined({ message: REQUIRED })
  @IsCalendarDate()
  @IsNotBeforeDate('departureDate', {
    message: 'La fecha de regreso no puede ser anterior a la fecha de ida',
  })
  returnDate?: string;

  @ParsePassengers()
  @IsPassengerCount()
  passengers: number = DEFAULT_PASSENGERS;
}
