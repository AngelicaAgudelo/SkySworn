import { BadRequestException } from '@nestjs/common';
import type { ApiErrorResponse } from '@skysworn/shared';
import { parsePnrCode } from './pnr-code.pipe';

const metadata = { type: 'param' as const, data: 'pnrCode' };

describe('parsePnrCode (A2)', () => {
  it.each([
    ['ABC234', 'ABC234'],
    ['abc234', 'ABC234'],
    ['Hk9Z2x', 'HK9Z2X'],
  ])('accepts %j as %j', (raw, expected) => {
    expect(parsePnrCode().transform(raw, metadata)).toBe(expected);
  });

  it.each(['ABC23', 'ABC2345', 'ABC10O', 'ABCI23', 'ABC 23', 'ABC-23', ''])(
    'rejects %j with 400',
    (raw) => {
      let caught: unknown;
      try {
        parsePnrCode().transform(raw, metadata);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(BadRequestException);
      expect((caught as BadRequestException).getResponse() as ApiErrorResponse).toMatchObject({
        statusCode: 400,
        errors: [{ field: 'pnrCode', message: 'Código de reserva inválido' }],
      });
    },
  );
});
