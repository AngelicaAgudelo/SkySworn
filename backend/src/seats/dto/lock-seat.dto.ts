import { IsUUID, ValidateIf } from 'class-validator';
import type { LockSeatRequest } from '@skysworn/shared';
import { IsPassengerCount } from '../../common/validation/validators';

export class LockSeatDto implements LockSeatRequest {
  @IsUUID('4', { message: 'Debe ser un UUID v4' })
  sessionId: string;

  // Absent means the server cap; an explicit null is rejected like any other non-integer.
  @ValidateIf((dto: LockSeatDto) => dto.maxSeats !== undefined)
  @IsPassengerCount()
  maxSeats?: number;
}
