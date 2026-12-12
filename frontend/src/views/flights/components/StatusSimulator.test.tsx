import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FlightDTO } from '@skysworn/shared';
import * as flightsService from '../../../services/flights.service';
import { ApiError } from '../../../services/api.client';
import { StatusSimulator } from './StatusSimulator';

const flight = (id: string, flightNumber: string, departureTime: string): FlightDTO => ({
  id,
  flightNumber,
  origin: 'BOG',
  destination: 'MDE',
  departureTime,
  arrivalTime: new Date(Date.parse(departureTime) + 55 * 60_000).toISOString(),
  basePrice: 250000,
  status: 'SCHEDULED',
  availableSeats: 100,
});

const flights = [
  flight('a', 'SK100-1220', '2099-12-20T11:00:00Z'),
  flight('b', 'SK101-1220', '2099-12-20T16:30:00Z'),
];

async function open() {
  const user = userEvent.setup();
  await user.click(screen.getByText('Simulador de estado'));
  return user;
}

describe('StatusSimulator', () => {
  afterEach(() => vi.restoreAllMocks());

  it('is collapsed until opened', async () => {
    render(<StatusSimulator flights={flights} onUpdated={() => undefined} />);
    expect(screen.getByLabelText('Vuelo')).not.toBeVisible();
    await open();
    expect(screen.getByLabelText('Vuelo')).toBeVisible();
  });

  it('lists the loaded flights and the four statuses', async () => {
    render(<StatusSimulator flights={flights} onUpdated={() => undefined} />);
    await open();
    const flightOptions = within(screen.getByLabelText('Vuelo')).getAllByRole('option');
    expect(flightOptions.map((o) => o.textContent)).toEqual([
      'Selecciona',
      'SK100-1220 · BOG → MDE · 06:00',
      'SK101-1220 · BOG → MDE · 11:30',
    ]);
    const statusOptions = within(screen.getByLabelText('Estado')).getAllByRole('option');
    expect(statusOptions.map((o) => o.textContent)).toEqual([
      'Selecciona',
      'A tiempo',
      'Retrasado',
      'Cancelado',
      'Agotado',
    ]);
  });

  it('applies the chosen status and reports the updated flight', async () => {
    const updated = { ...flights[1], status: 'CANCELLED' as const };
    const spy = vi.spyOn(flightsService, 'updateFlightStatus').mockResolvedValue(updated);
    const onUpdated = vi.fn();
    render(<StatusSimulator flights={flights} onUpdated={onUpdated} />);
    const user = await open();

    const apply = screen.getByRole('button', { name: 'Aplicar estado' });
    expect(apply).toBeDisabled();
    await user.selectOptions(screen.getByLabelText('Vuelo'), 'b');
    await user.selectOptions(screen.getByLabelText('Estado'), 'CANCELLED');
    await user.click(apply);

    expect(spy).toHaveBeenCalledWith('b', 'CANCELLED');
    expect(onUpdated).toHaveBeenCalledWith(updated);
  });

  it('shows the API error and does not report an update', async () => {
    vi.spyOn(flightsService, 'updateFlightStatus').mockRejectedValue(
      new ApiError(404, 'Vuelo no encontrado'),
    );
    const onUpdated = vi.fn();
    render(<StatusSimulator flights={flights} onUpdated={onUpdated} />);
    const user = await open();
    await user.selectOptions(screen.getByLabelText('Vuelo'), 'a');
    await user.selectOptions(screen.getByLabelText('Estado'), 'DELAYED');
    await user.click(screen.getByRole('button', { name: 'Aplicar estado' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Vuelo no encontrado');
    expect(onUpdated).not.toHaveBeenCalled();
  });

  it('drops a selected flight that is no longer listed', async () => {
    const { rerender } = render(<StatusSimulator flights={flights} onUpdated={() => undefined} />);
    const user = await open();
    await user.selectOptions(screen.getByLabelText('Vuelo'), 'b');
    rerender(<StatusSimulator flights={[flights[0]]} onUpdated={() => undefined} />);
    expect(screen.getByLabelText('Vuelo')).toHaveValue('');
  });
});
