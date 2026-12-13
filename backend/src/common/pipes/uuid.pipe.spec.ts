import { BadRequestException } from '@nestjs/common';
import type { ApiErrorResponse } from '@skysworn/shared';
import { parseUuidV4 } from './uuid.pipe';

const metadata = { type: 'param' as const, data: 'id' };

async function errorBody(value: string | undefined): Promise<ApiErrorResponse> {
  try {
    // An absent header reaches the pipe as undefined.
    await parseUuidV4('id').transform(value as string, metadata);
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestException);
    return (error as BadRequestException).getResponse() as ApiErrorResponse;
  }
  throw new Error('Expected BadRequestException');
}

describe('parseUuidV4', () => {
  it('accepts a v4 UUID', async () => {
    const id = '3f2b8c1e-9a4d-4c6b-8e2f-1a2b3c4d5e6f';
    await expect(parseUuidV4('id').transform(id, metadata)).resolves.toBe(id);
  });

  it.each([
    ['not a UUID', 'abc'],
    ['a v1 UUID', 'a8098c1a-f86e-11da-bd1a-00112444be1e'],
    ['the nil UUID', '00000000-0000-0000-0000-000000000000'],
    ['a missing value (absent header)', undefined],
    ['an empty value', ''],
  ])('rejects %s with the field error format', async (_label, value) => {
    expect(await errorBody(value)).toEqual({
      statusCode: 400,
      error: 'Bad Request',
      message: 'Parámetros inválidos',
      errors: [{ field: 'id', message: 'Debe ser un UUID v4' }],
    });
  });
});
