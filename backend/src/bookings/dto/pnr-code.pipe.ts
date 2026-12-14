import { BadRequestException, type PipeTransform } from '@nestjs/common';
import { PNR_ALPHABET, PNR_LENGTH, type ApiErrorResponse } from '@skysworn/shared';

const PNR = new RegExp(`^[${PNR_ALPHABET}]{${PNR_LENGTH}}$`);

/** A2: 6 characters of the PNR alphabet, case-insensitive, returned in uppercase. */
export function parsePnrCode(): PipeTransform<string, string> {
  return {
    transform(value: string): string {
      const pnr = String(value).toUpperCase();
      if (PNR.test(pnr)) return pnr;
      const body: ApiErrorResponse = {
        statusCode: 400,
        error: 'Bad Request',
        message: 'Parámetros inválidos',
        errors: [{ field: 'pnrCode', message: 'Código de reserva inválido' }],
      };
      throw new BadRequestException(body);
    },
  };
}
