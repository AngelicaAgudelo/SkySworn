import { BadRequestException } from '@nestjs/common';
import type { ApiErrorResponse } from '@skysworn/shared';
import { createValidationPipe } from '../../common/pipes/validation.pipe';
import { addDaysUtc, todayUtc } from '../../common/validation/calendar-date';
import { SearchFlightsQueryDto } from './search-flights-query.dto';

const metadata = { type: 'query' as const, metatype: SearchFlightsQueryDto, data: '' };
const tomorrow = addDaysUtc(todayUtc(), 1);
const valid = { tripType: 'ONE_WAY', origin: 'BOG', destination: 'MDE', departureDate: tomorrow };

function transform(query: Record<string, unknown>): Promise<SearchFlightsQueryDto> {
  return createValidationPipe().transform(query, metadata) as Promise<SearchFlightsQueryDto>;
}

async function fieldsWithError(query: Record<string, unknown>): Promise<string[]> {
  try {
    await transform(query);
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestException);
    const body = (error as BadRequestException).getResponse() as ApiErrorResponse;
    return [...new Set(body.errors.map((e) => e.field))];
  }
  throw new Error('Se esperaba BadRequestException');
}

describe('SearchFlightsQueryDto', () => {
  it('acepta una búsqueda ONE_WAY válida', async () => {
    await expect(transform(valid)).resolves.toMatchObject(valid);
  });

  it('acepta la fecha de hoy (UTC)', async () => {
    await expect(transform({ ...valid, departureDate: todayUtc() })).resolves.toBeDefined();
  });

  it('normaliza origin/destination con trim y mayúsculas', async () => {
    const dto = await transform({ ...valid, origin: ' bog ', destination: 'mde' });
    expect(dto.origin).toBe('BOG');
    expect(dto.destination).toBe('MDE');
  });

  it.each([
    ['falta tripType', { tripType: undefined }, 'tripType'],
    ['tripType fuera del enum', { tripType: 'FOO' }, 'tripType'],
    ['falta origin', { origin: undefined }, 'origin'],
    ['origin de 2 letras', { origin: 'BO' }, 'origin'],
    ['origin con dígito', { origin: 'B0G' }, 'origin'],
    ['origin con caracter especial', { origin: 'BOG;' }, 'origin'],
    ['origin con HTML', { origin: '<script>' }, 'origin'],
    ['origin con inyección SQL', { origin: "' OR 1=1--" }, 'origin'],
    ['origin repetido (arreglo)', { origin: ['BOG', 'MDE'] }, 'origin'],
    ['falta destination', { destination: undefined }, 'destination'],
    ['origin = destination', { origin: 'BOG', destination: 'BOG' }, 'destination'],
    ['iguales tras normalizar', { origin: ' bog ', destination: 'BOG' }, 'destination'],
    ['falta departureDate', { departureDate: undefined }, 'departureDate'],
    ['fecha inexistente', { departureDate: '2026-02-30' }, 'departureDate'],
    ['fecha en texto', { departureDate: 'mañana' }, 'departureDate'],
    ['fecha con barras', { departureDate: '2026/12/20' }, 'departureDate'],
    ['fecha pasada', { departureDate: addDaysUtc(todayUtc(), -1) }, 'departureDate'],
    ['returnDate en ONE_WAY', { returnDate: addDaysUtc(tomorrow, 2) }, 'returnDate'],
    ['returnDate vacío en ONE_WAY', { returnDate: '' }, 'returnDate'],
    ['parámetro extra', { foo: '1' }, 'foo'],
  ])('rechaza: %s → error en %s', async (_label, override, field) => {
    expect(await fieldsWithError({ ...valid, ...override })).toContain(field);
  });

  it('los mensajes de error no repiten el valor recibido', async () => {
    try {
      await transform({ ...valid, origin: '<script>alert(1)</script>' });
    } catch (error) {
      const body = (error as BadRequestException).getResponse() as ApiErrorResponse;
      expect(JSON.stringify(body)).not.toContain('script');
      return;
    }
    throw new Error('Se esperaba BadRequestException');
  });
});
