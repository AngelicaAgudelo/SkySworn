import { IsDefined, IsIn, IsString, Matches, ValidateIf } from 'class-validator';
import { TripType, type FlightSearchQuery } from '@skysworn/shared';
import {
  IsAbsentUnless,
  IsCalendarDate,
  IsDifferentFrom,
  IsNotBeforeTodayUtc,
  NormalizeIata,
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

  /** Forbidden in ONE_WAY. ROUND_TRIP presence and ordering rules arrive in S2. */
  @ValidateIf((dto: SearchFlightsQueryDto) => dto.returnDate !== undefined)
  @IsAbsentUnless((dto: SearchFlightsQueryDto) => dto.tripType === TripType.ROUND_TRIP, {
    message: 'No se permite returnDate en un viaje solo ida (ONE_WAY)',
  })
  @IsCalendarDate()
  returnDate?: string;
}
