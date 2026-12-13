import { BadRequestException } from '@nestjs/common';
import type { ApiErrorResponse } from '@skysworn/shared';
import { createValidationPipe } from '../../common/pipes/validation.pipe';
import { LockSeatDto } from './lock-seat.dto';

const metadata = { type: 'body' as const, metatype: LockSeatDto, data: '' };
const sessionId = '0f8e3b1c-6a2d-4c55-9e7a-2b1f4d6c8a90';

function transform(body: unknown): Promise<LockSeatDto> {
  return createValidationPipe().transform(body, metadata) as Promise<LockSeatDto>;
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

describe('LockSeatDto', () => {
  it('accepts a sessionId without maxSeats', async () => {
    const dto = await transform({ sessionId });
    expect(dto).toEqual({ sessionId });
  });

  it.each([1, 2, 6])('accepts maxSeats=%i', async (maxSeats) => {
    expect((await transform({ sessionId, maxSeats })).maxSeats).toBe(maxSeats);
  });

  it.each([
    ['missing', {}],
    ['not a UUID', { sessionId: 'abc' }],
    ['a UUID v1', { sessionId: 'a8098c1a-f86e-11da-bd1a-00112444be1e' }],
    ['not a string', { sessionId: 42 }],
  ])('rejects a sessionId that is %s', async (_case, body) => {
    expect(await errors(body)).toEqual([{ field: 'sessionId', message: 'Debe ser un UUID v4' }]);
  });

  it.each([0, 7, 99, 1.5, '2', null, true])('rejects maxSeats=%p', async (maxSeats) => {
    expect(await errors({ sessionId, maxSeats })).toEqual([
      { field: 'maxSeats', message: 'Debe ser un número entero entre 1 y 6' },
    ]);
  });

  it('rejects properties outside the contract', async () => {
    expect(await errors({ sessionId, seatId: sessionId })).toEqual([
      { field: 'seatId', message: 'Campo no permitido' },
    ]);
  });
});
