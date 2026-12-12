import { BadRequestException } from '@nestjs/common';
import type { ApiErrorResponse } from '@skysworn/shared';
import { createValidationPipe } from '../../common/pipes/validation.pipe';
import { UpdateFlightStatusDto } from './update-flight-status.dto';

const metadata = { type: 'body' as const, metatype: UpdateFlightStatusDto, data: '' };

function transform(body: unknown): Promise<UpdateFlightStatusDto> {
  return createValidationPipe().transform(body, metadata) as Promise<UpdateFlightStatusDto>;
}

async function errorsOf(body: unknown): Promise<ApiErrorResponse['errors']> {
  try {
    await transform(body);
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestException);
    return ((error as BadRequestException).getResponse() as ApiErrorResponse).errors;
  }
  throw new Error('Expected BadRequestException');
}

describe('UpdateFlightStatusDto', () => {
  it.each(['SCHEDULED', 'DELAYED', 'CANCELLED', 'SOLD_OUT'])('accepts %s', async (status) => {
    await expect(transform({ status })).resolves.toEqual({ status });
  });

  it('rejects a status outside the enum', async () => {
    expect(await errorsOf({ status: 'LANDED' })).toEqual([
      { field: 'status', message: 'Debe ser SCHEDULED, DELAYED, CANCELLED o SOLD_OUT' },
    ]);
  });

  it('rejects a lowercase status', async () => {
    expect((await errorsOf({ status: 'delayed' })).map((e) => e.field)).toEqual(['status']);
  });

  it('requires status', async () => {
    expect(await errorsOf({})).toContainEqual({ field: 'status', message: 'Campo obligatorio' });
  });

  it('rejects extra fields', async () => {
    expect(await errorsOf({ status: 'DELAYED', availableSeats: 0 })).toEqual([
      { field: 'availableSeats', message: 'Campo no permitido' },
    ]);
  });
});
