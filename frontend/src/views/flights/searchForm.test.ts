import { isSearchFormValid, toSearchQuery, validateSearchForm } from './searchForm';

const TODAY = '2026-12-12';
const valid = { origin: 'BOG', destination: 'MDE', departureDate: '2026-12-20' };

describe('validateSearchForm', () => {
  it('sin errores para datos válidos (incluida la fecha de hoy)', () => {
    expect(validateSearchForm(valid, TODAY)).toEqual({});
    expect(validateSearchForm({ ...valid, departureDate: TODAY }, TODAY)).toEqual({});
  });

  it('exige los campos obligatorios', () => {
    expect(validateSearchForm({ origin: '', destination: '', departureDate: '' }, TODAY)).toEqual({
      origin: 'Selecciona el origen',
      destination: 'Selecciona el destino',
      departureDate: 'Selecciona la fecha de ida',
    });
  });

  it('origen = destino es un error en destino', () => {
    expect(validateSearchForm({ ...valid, destination: 'BOG' }, TODAY)).toEqual({
      destination: 'El destino debe ser distinto del origen',
    });
  });

  it('rechaza fechas pasadas o inválidas', () => {
    expect(validateSearchForm({ ...valid, departureDate: '2026-12-11' }, TODAY)).toEqual({
      departureDate: 'La fecha no puede ser anterior a hoy',
    });
    expect(validateSearchForm({ ...valid, departureDate: '2026-02-30' }, TODAY)).toEqual({
      departureDate: 'Fecha inválida',
    });
  });

  it('rechaza aeropuertos fuera del catálogo', () => {
    expect(validateSearchForm({ ...valid, origin: 'XXX' }, TODAY)).toEqual({
      origin: 'Aeropuerto no disponible',
    });
  });

  it('isSearchFormValid refleja la ausencia de errores', () => {
    expect(isSearchFormValid(valid, TODAY)).toBe(true);
    expect(isSearchFormValid({ ...valid, origin: '' }, TODAY)).toBe(false);
  });

  it('toSearchQuery arma la consulta ONE_WAY', () => {
    expect(toSearchQuery(valid)).toEqual({ tripType: 'ONE_WAY', ...valid });
  });
});
