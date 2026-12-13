import { IsDefined, IsIn } from 'class-validator';
import { FlightStatus, type UpdateFlightStatusRequest } from '@skysworn/shared';

export class UpdateFlightStatusDto implements UpdateFlightStatusRequest {
  @IsDefined({ message: 'Campo obligatorio' })
  @IsIn(Object.values(FlightStatus), {
    message: 'Debe ser SCHEDULED, DELAYED, CANCELLED o SOLD_OUT',
  })
  status: FlightStatus;
}
