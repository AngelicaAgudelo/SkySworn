import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SearchBar } from './SearchBar';

const TODAY = '2026-12-12';

function setup(props: Partial<Parameters<typeof SearchBar>[0]> = {}) {
  const onSearch = vi.fn();
  const user = userEvent.setup();
  render(<SearchBar onSearch={onSearch} today={TODAY} {...props} />);
  return {
    onSearch,
    user,
    origin: screen.getByLabelText('Origen') as HTMLSelectElement,
    destination: screen.getByLabelText('Destino') as HTMLSelectElement,
    date: screen.getByLabelText('Fecha de ida') as HTMLInputElement,
    submit: screen.getByRole('button', { name: /Buscar vuelos|Buscando/ }),
  };
}

describe('SearchBar (ONE_WAY)', () => {
  it('lists airports as "IATA — Ciudad"', () => {
    const { origin } = setup();
    expect(screen.getAllByRole('option', { name: 'BOG — Bogotá' })).toHaveLength(2);
    expect(origin.options.length).toBeGreaterThan(4);
  });

  it('the date picker blocks days before today UTC (min)', () => {
    const { date } = setup();
    expect(date).toHaveAttribute('min', TODAY);
    expect(date).toHaveAttribute('type', 'date');
  });

  it('defaults min to the current UTC date', () => {
    render(<SearchBar onSearch={vi.fn()} />);
    expect(screen.getByLabelText('Fecha de ida')).toHaveAttribute(
      'min',
      new Date().toISOString().slice(0, 10),
    );
  });

  it('keeps the button disabled until the data is valid', async () => {
    const { user, origin, destination, date, submit } = setup();
    expect(submit).toBeDisabled();
    await user.selectOptions(origin, 'BOG');
    expect(submit).toBeDisabled();
    await user.selectOptions(destination, 'MDE');
    expect(submit).toBeDisabled();
    fireEvent.change(date, { target: { value: '2026-12-20' } });
    expect(submit).toBeEnabled();
  });

  it('shows an inline error when origin = destination and disables search', async () => {
    const { user, origin, destination, date, submit } = setup();
    await user.selectOptions(origin, 'BOG');
    fireEvent.change(date, { target: { value: '2026-12-20' } });
    await user.selectOptions(destination, 'BOG');
    expect(screen.getByText('El destino debe ser distinto del origen')).toBeInTheDocument();
    expect(destination).toHaveAttribute('aria-invalid', 'true');
    expect(submit).toBeDisabled();
  });

  it('hides errors for untouched fields', () => {
    setup();
    expect(screen.queryByText('Selecciona el origen')).not.toBeInTheDocument();
  });

  it('shows an inline error for a past date', () => {
    const { date } = setup();
    fireEvent.change(date, { target: { value: '2026-12-01' } });
    expect(screen.getByText('La fecha no puede ser anterior a hoy')).toBeInTheDocument();
  });

  it('calls onSearch with the ONE_WAY query on submit', async () => {
    const { user, origin, destination, date, submit, onSearch } = setup();
    await user.selectOptions(origin, 'BOG');
    await user.selectOptions(destination, 'CTG');
    fireEvent.change(date, { target: { value: '2026-12-20' } });
    await user.click(submit);
    expect(onSearch).toHaveBeenCalledWith({
      tripType: 'ONE_WAY',
      origin: 'BOG',
      destination: 'CTG',
      departureDate: '2026-12-20',
    });
  });

  it('disables the button while loading', async () => {
    const { user, origin, destination, date } = setup({ loading: true });
    await user.selectOptions(origin, 'BOG');
    await user.selectOptions(destination, 'CTG');
    fireEvent.change(date, { target: { value: '2026-12-20' } });
    expect(screen.getByRole('button', { name: /Buscando/ })).toBeDisabled();
  });
});
