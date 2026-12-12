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
