import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  DEFAULT_PASSENGERS,
  MAX_PASSENGERS,
  MIN_PASSENGERS,
  parsePassengers,
  type FlightSearchQuery,
} from '../src';

describe('shared/passengers', () => {
  it('the spec range is 1 to 6 with 1 by default', () => {
    expect([MIN_PASSENGERS, MAX_PASSENGERS, DEFAULT_PASSENGERS]).toEqual([1, 6, 1]);
  });

  it.each([
    ['1', 1],
    ['4', 4],
    ['6', 6],
  ])('parses %j as %i', (raw, expected) => {
    expect(parsePassengers(raw)).toBe(expected);
  });

  it.each(['0', '7', '1.5', 'abc', '1e0', '-1', ' 2', '2 ', '02', '+3', '0x3', '', '10'])(
    'rejects %j',
    (raw) => {
      expect(parsePassengers(raw)).toBeNull();
    },
  );

  it.each([null, undefined, 3, ['3'], {}])('rejects the non-string %j', (raw) => {
    expect(parsePassengers(raw)).toBeNull();
  });

  it('FlightSearchQuery takes an optional passengers count', () => {
    expectTypeOf<FlightSearchQuery['passengers']>().toEqualTypeOf<number | undefined>();
  });
});
