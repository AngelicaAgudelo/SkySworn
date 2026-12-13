import { fireEvent, render, screen, within } from '@testing-library/react';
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
      passengers: 1,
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

describe('SearchBar (ROUND_TRIP)', () => {
  async function fillRoute(user: ReturnType<typeof userEvent.setup>) {
    await user.selectOptions(screen.getByLabelText('Origen'), 'BOG');
    await user.selectOptions(screen.getByLabelText('Destino'), 'CTG');
    fireEvent.change(screen.getByLabelText('Fecha de ida'), { target: { value: '2026-12-20' } });
  }

  it('starts as ONE_WAY without a return date field', () => {
    setup();
    expect(screen.getByRole('radio', { name: 'Solo ida' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.queryByLabelText('Fecha de regreso')).not.toBeInTheDocument();
  });

  it('the toggle shows and hides the return date field', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('radio', { name: 'Ida y vuelta' }));
    expect(screen.getByLabelText('Fecha de regreso')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Solo ida' }));
    expect(screen.queryByLabelText('Fecha de regreso')).not.toBeInTheDocument();
  });

  it('the return date min follows the departure date (today before one is chosen)', async () => {
    const { user, date } = setup();
    await user.click(screen.getByRole('radio', { name: 'Ida y vuelta' }));
    expect(screen.getByLabelText('Fecha de regreso')).toHaveAttribute('min', TODAY);
    fireEvent.change(date, { target: { value: '2026-12-20' } });
    expect(screen.getByLabelText('Fecha de regreso')).toHaveAttribute('min', '2026-12-20');
  });

  it('requires the return date before enabling the search', async () => {
    const { user, submit } = setup();
    await fillRoute(user);
    expect(submit).toBeEnabled();
    await user.click(screen.getByRole('radio', { name: 'Ida y vuelta' }));
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Fecha de regreso'), {
      target: { value: '2026-12-23' },
    });
    expect(submit).toBeEnabled();
  });

  it('shows an inline error when the departure ends up after the return', async () => {
    const { user, date, submit } = setup();
    await fillRoute(user);
    await user.click(screen.getByRole('radio', { name: 'Ida y vuelta' }));
    const returnDate = screen.getByLabelText('Fecha de regreso');
    fireEvent.change(returnDate, { target: { value: '2026-12-23' } });
    fireEvent.change(date, { target: { value: '2026-12-25' } });
    expect(screen.getByText('El regreso no puede ser antes de la ida')).toBeInTheDocument();
    expect(returnDate).toHaveAttribute('aria-invalid', 'true');
    expect(submit).toBeDisabled();
  });

  it('switching back to ONE_WAY clears the return value and its error', async () => {
    const { user, date, submit } = setup();
    await fillRoute(user);
    await user.click(screen.getByRole('radio', { name: 'Ida y vuelta' }));
    fireEvent.change(screen.getByLabelText('Fecha de regreso'), {
      target: { value: '2026-12-19' },
    });
    expect(screen.getByText('El regreso no puede ser antes de la ida')).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'Solo ida' }));
    expect(screen.queryByText('El regreso no puede ser antes de la ida')).not.toBeInTheDocument();
    expect(submit).toBeEnabled();

    await user.click(screen.getByRole('radio', { name: 'Ida y vuelta' }));
    expect(screen.getByLabelText('Fecha de regreso')).toHaveValue('');
    expect(screen.queryByText(/regreso/i, { selector: 'p' })).not.toBeInTheDocument();
    expect(date).toHaveValue('2026-12-20');
  });

  it('calls onSearch with the ROUND_TRIP query on submit', async () => {
    const { user, submit, onSearch } = setup();
    await fillRoute(user);
    await user.click(screen.getByRole('radio', { name: 'Ida y vuelta' }));
    fireEvent.change(screen.getByLabelText('Fecha de regreso'), {
      target: { value: '2026-12-23' },
    });
    await user.click(submit);
    expect(onSearch).toHaveBeenCalledWith({
      tripType: 'ROUND_TRIP',
      origin: 'BOG',
      destination: 'CTG',
      departureDate: '2026-12-20',
      returnDate: '2026-12-23',
      passengers: 1,
    });
  });
});

describe('SearchBar swap', () => {
  it('swaps origin and destination in one click and searches the reverse route', async () => {
    const { user, origin, destination, date, submit, onSearch } = setup();
    await user.selectOptions(origin, 'BOG');
    await user.selectOptions(destination, 'MDE');
    fireEvent.change(date, { target: { value: '2026-12-20' } });

    await user.click(screen.getByRole('button', { name: 'Invertir origen y destino' }));

    expect(origin).toHaveValue('MDE');
    expect(destination).toHaveValue('BOG');
    await user.click(submit);
    expect(onSearch).toHaveBeenCalledWith(
      expect.objectContaining({ origin: 'MDE', destination: 'BOG' }),
    );
  });

  it('revalidates both fields after swapping', async () => {
    const { user, origin, destination, submit } = setup();
    await user.selectOptions(origin, 'BOG');

    await user.click(screen.getByRole('button', { name: 'Invertir origen y destino' }));

    expect(origin).toHaveValue('');
    expect(destination).toHaveValue('BOG');
    expect(screen.getByText('Selecciona el origen')).toBeInTheDocument();
    expect(origin).toHaveAttribute('aria-invalid', 'true');
    expect(submit).toBeDisabled();
  });
});

describe('SearchBar passengers stepper', () => {
  const add = () => screen.getByRole('button', { name: 'Agregar un pasajero' });
  const remove = () => screen.getByRole('button', { name: 'Quitar un pasajero' });
  const count = () => screen.getByRole('group', { name: 'Pasajeros' });

  it('starts at 1 with the passenger icon and cannot go below 1', async () => {
    const { user } = setup();
    expect(screen.getByTestId('passenger-count')).toHaveTextContent(/^1 pasajero$/);
    expect(within(count()).getByTestId('icon-passenger')).toBeInTheDocument();
    expect(remove()).toBeDisabled();
    await user.click(remove());
    expect(screen.getByTestId('passenger-count')).toHaveTextContent(/^1 pasajero$/);
  });

  it('goes up to 6 and stops there', async () => {
    const { user } = setup();
    for (let i = 0; i < 7; i += 1) {
      if (!add().hasAttribute('disabled')) await user.click(add());
    }
    expect(screen.getByTestId('passenger-count')).toHaveTextContent(/^6 pasajeros$/);
    expect(add()).toBeDisabled();
    expect(remove()).toBeEnabled();
    await user.click(remove());
    expect(screen.getByTestId('passenger-count')).toHaveTextContent(/^5 pasajeros$/);
  });

  it('searches with the chosen count', async () => {
    const { user, origin, destination, date, submit, onSearch } = setup();
    await user.selectOptions(origin, 'BOG');
    await user.selectOptions(destination, 'CTG');
    fireEvent.change(date, { target: { value: '2026-12-20' } });
    await user.click(add());
    await user.click(add());
    await user.click(submit);
    expect(onSearch).toHaveBeenCalledWith(expect.objectContaining({ passengers: 3 }));
  });
});

describe('SearchBar icons', () => {
  it('the swap button uses the brand swap icon', () => {
    setup();
    const swap = screen.getByRole('button', { name: 'Invertir origen y destino' });
    expect(within(swap).getByTestId('icon-swap')).toBeInTheDocument();
    expect(swap).not.toHaveTextContent('⇄');
  });
});
