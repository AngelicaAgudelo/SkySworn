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
  it('accepts a valid ONE_WAY search', async () => {
    await expect(transform(valid)).resolves.toMatchObject(valid);
  });

  it('accepts today (UTC)', async () => {
    await expect(transform({ ...valid, departureDate: todayUtc() })).resolves.toBeDefined();
  });

  it('defaults passengers to 1', async () => {
    expect((await transform(valid)).passengers).toBe(1);
  });

  it.each([1, 3, 6])('accepts passengers=%i as an integer', async (passengers) => {
    expect((await transform({ ...valid, passengers: String(passengers) })).passengers).toBe(
      passengers,
    );
  });

  it('trims and uppercases origin/destination', async () => {
    const dto = await transform({ ...valid, origin: ' bog ', destination: 'mde' });
    expect(dto.origin).toBe('BOG');
    expect(dto.destination).toBe('MDE');
  });

  it.each([
    ['missing tripType', { tripType: undefined }, 'tripType'],
    ['tripType outside the enum', { tripType: 'FOO' }, 'tripType'],
    ['missing origin', { origin: undefined }, 'origin'],
    ['2-letter origin', { origin: 'BO' }, 'origin'],
    ['origin with a digit', { origin: 'B0G' }, 'origin'],
    ['origin with a special character', { origin: 'BOG;' }, 'origin'],
    ['origin with HTML', { origin: '<script>' }, 'origin'],
    ['origin with SQL injection', { origin: "' OR 1=1--" }, 'origin'],
    ['repeated origin (array)', { origin: ['BOG', 'MDE'] }, 'origin'],
    ['missing destination', { destination: undefined }, 'destination'],
    ['origin = destination', { origin: 'BOG', destination: 'BOG' }, 'destination'],
    ['equal after normalization', { origin: ' bog ', destination: 'BOG' }, 'destination'],
    ['missing departureDate', { departureDate: undefined }, 'departureDate'],
    ['non-existent date', { departureDate: '2026-02-30' }, 'departureDate'],
    ['date as free text', { departureDate: 'mañana' }, 'departureDate'],
    ['date with slashes', { departureDate: '2026/12/20' }, 'departureDate'],
    ['past date', { departureDate: addDaysUtc(todayUtc(), -1) }, 'departureDate'],
    ['returnDate in ONE_WAY', { returnDate: addDaysUtc(tomorrow, 2) }, 'returnDate'],
    ['empty returnDate in ONE_WAY', { returnDate: '' }, 'returnDate'],
    ['extra parameter', { foo: '1' }, 'foo'],
    ['passengers=0', { passengers: '0' }, 'passengers'],
    ['passengers=7', { passengers: '7' }, 'passengers'],
    ['passengers=1.5', { passengers: '1.5' }, 'passengers'],
    ['passengers=abc', { passengers: 'abc' }, 'passengers'],
    ['passengers=1e0', { passengers: '1e0' }, 'passengers'],
    ['passengers=-1', { passengers: '-1' }, 'passengers'],
    ['passengers=" 2"', { passengers: ' 2' }, 'passengers'],
    ['passengers=02', { passengers: '02' }, 'passengers'],
    ['empty passengers', { passengers: '' }, 'passengers'],
    ['repeated passengers (array)', { passengers: ['2', '3'] }, 'passengers'],
  ])('rejects %s → error on %s', async (_label, override, field) => {
    expect(await fieldsWithError({ ...valid, ...override })).toContain(field);
  });

  it('error messages never echo the received value', async () => {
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

describe('SearchFlightsQueryDto (ROUND_TRIP)', () => {
  const roundTrip = { ...valid, tripType: 'ROUND_TRIP', returnDate: addDaysUtc(tomorrow, 3) };

  it('accepts a valid ROUND_TRIP search', async () => {
    await expect(transform(roundTrip)).resolves.toMatchObject(roundTrip);
  });

  it('accepts a same-day return', async () => {
    await expect(transform({ ...roundTrip, returnDate: tomorrow })).resolves.toBeDefined();
  });

  it.each([
    ['missing returnDate', { returnDate: undefined }],
    ['empty returnDate', { returnDate: '' }],
    ['returnDate before departureDate', { returnDate: todayUtc() }],
    ['returnDate with an invalid month', { returnDate: '2026-13-01' }],
    ['returnDate as free text', { returnDate: 'luego' }],
  ])('rejects %s → error on returnDate', async (_label, override) => {
    expect(await fieldsWithError({ ...roundTrip, ...override })).toEqual(['returnDate']);
  });

  it('reports returnDate as required when it is missing', async () => {
    try {
      await transform({ ...roundTrip, returnDate: undefined });
    } catch (error) {
      const body = (error as BadRequestException).getResponse() as ApiErrorResponse;
      expect(body.errors).toContainEqual({ field: 'returnDate', message: 'Campo obligatorio' });
      return;
    }
    throw new Error('Expected BadRequestException');
  });

  it('reports a return before departure with a specific message', async () => {
    try {
      await transform({ ...roundTrip, returnDate: todayUtc() });
    } catch (error) {
      const body = (error as BadRequestException).getResponse() as ApiErrorResponse;
      expect(body.errors).toEqual([
        {
          field: 'returnDate',
          message: 'La fecha de regreso no puede ser anterior a la fecha de ida',
        },
      ]);
      return;
    }
    throw new Error('Expected BadRequestException');
  });

  it('does not compare dates when departureDate is invalid', async () => {
    expect(await fieldsWithError({ ...roundTrip, departureDate: '2026-02-30' })).toEqual([
      'departureDate',
    ]);
  });
});
