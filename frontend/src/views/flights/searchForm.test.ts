import { isSearchFormValid, toSearchQuery, validateSearchForm } from './searchForm';

const TODAY = '2026-12-12';
const valid = { origin: 'BOG', destination: 'MDE', departureDate: '2026-12-20' };

describe('validateSearchForm', () => {
  it('has no errors for valid data (today included)', () => {
    expect(validateSearchForm(valid, TODAY)).toEqual({});
    expect(validateSearchForm({ ...valid, departureDate: TODAY }, TODAY)).toEqual({});
  });

  it('requires the mandatory fields', () => {
    expect(validateSearchForm({ origin: '', destination: '', departureDate: '' }, TODAY)).toEqual({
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

  it('toSearchQuery builds the ONE_WAY query', () => {
    expect(toSearchQuery(valid)).toEqual({ tripType: 'ONE_WAY', ...valid });
  });
});
