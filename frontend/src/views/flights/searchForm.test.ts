import {
  EMPTY_SEARCH_FORM,
  isSearchFormValid,
  toSearchQuery,
  validateSearchForm,
  withTripType,
  type SearchFormValues,
} from './searchForm';

const TODAY = '2026-12-12';
const valid: SearchFormValues = {
  tripType: 'ONE_WAY',
  origin: 'BOG',
  destination: 'MDE',
  departureDate: '2026-12-20',
  returnDate: '',
  passengers: 1,
};
const roundTrip: SearchFormValues = { ...valid, tripType: 'ROUND_TRIP', returnDate: '2026-12-23' };

describe('validateSearchForm', () => {
  it('has no errors for valid data (today included)', () => {
    expect(validateSearchForm(valid, TODAY)).toEqual({});
    expect(validateSearchForm({ ...valid, departureDate: TODAY }, TODAY)).toEqual({});
  });

  it('requires the mandatory fields', () => {
    expect(validateSearchForm(EMPTY_SEARCH_FORM, TODAY)).toEqual({
      origin: 'Selecciona el origen',
      destination: 'Selecciona el destino',
      departureDate: 'Selecciona la fecha de ida',
    });
  });

  it('origin = destination is reported on destination', () => {
    expect(validateSearchForm({ ...valid, destination: 'BOG' }, TODAY)).toEqual({
      destination: 'El destino debe ser distinto del origen',
    });
  });

  it('rejects past or invalid dates', () => {
    expect(validateSearchForm({ ...valid, departureDate: '2026-12-11' }, TODAY)).toEqual({
      departureDate: 'La fecha no puede ser anterior a hoy',
    });
    expect(validateSearchForm({ ...valid, departureDate: '2026-02-30' }, TODAY)).toEqual({
      departureDate: 'Fecha inválida',
    });
  });

  it('rejects airports outside the catalog', () => {
    expect(validateSearchForm({ ...valid, origin: 'XXX' }, TODAY)).toEqual({
      origin: 'Aeropuerto no disponible',
    });
  });

  it('isSearchFormValid reflects the absence of errors', () => {
    expect(isSearchFormValid(valid, TODAY)).toBe(true);
    expect(isSearchFormValid({ ...valid, origin: '' }, TODAY)).toBe(false);
  });

  it('toSearchQuery builds the ONE_WAY query without returnDate', () => {
    expect(toSearchQuery({ ...valid, returnDate: '2026-12-23' })).toEqual({
      tripType: 'ONE_WAY',
      origin: 'BOG',
      destination: 'MDE',
      departureDate: '2026-12-20',
      passengers: 1,
    });
  });

  it('toSearchQuery carries the passengers count', () => {
    expect(toSearchQuery({ ...valid, passengers: 4 })).toMatchObject({ passengers: 4 });
  });
});

describe('validateSearchForm (ROUND_TRIP)', () => {
  it('has no errors for a valid round trip, same-day return included', () => {
    expect(validateSearchForm(roundTrip, TODAY)).toEqual({});
    expect(validateSearchForm({ ...roundTrip, returnDate: '2026-12-20' }, TODAY)).toEqual({});
  });

  it('requires the return date', () => {
    expect(validateSearchForm({ ...roundTrip, returnDate: '' }, TODAY)).toEqual({
      returnDate: 'Selecciona la fecha de regreso',
    });
  });

  it('rejects an invalid return date', () => {
    expect(validateSearchForm({ ...roundTrip, returnDate: '2026-13-01' }, TODAY)).toEqual({
      returnDate: 'Fecha inválida',
    });
  });

  it('reports a departure after the return on returnDate', () => {
    expect(validateSearchForm({ ...roundTrip, returnDate: '2026-12-19' }, TODAY)).toEqual({
      returnDate: 'El regreso no puede ser antes de la ida',
    });
  });

  it('ignores returnDate in ONE_WAY', () => {
    expect(validateSearchForm({ ...valid, returnDate: 'garbage' }, TODAY)).toEqual({});
  });

  it('toSearchQuery builds the ROUND_TRIP query with returnDate', () => {
    expect(toSearchQuery(roundTrip)).toEqual({
      tripType: 'ROUND_TRIP',
      origin: 'BOG',
      destination: 'MDE',
      departureDate: '2026-12-20',
      returnDate: '2026-12-23',
      passengers: 1,
    });
  });
});

describe('withTripType', () => {
  it('switching to ONE_WAY clears the return date', () => {
    expect(withTripType(roundTrip, 'ONE_WAY')).toEqual({ ...valid, returnDate: '' });
  });

  it('switching to ROUND_TRIP keeps the other fields', () => {
    expect(withTripType(valid, 'ROUND_TRIP')).toEqual({ ...valid, tripType: 'ROUND_TRIP' });
  });
});
