import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FlightDTO } from '@skysworn/shared';
import { FlightsView } from './FlightsView';
import * as flightsService from '../../services/flights.service';
import { ApiError } from '../../services/api.client';

const flight = (
  id: string,
  flightNumber: string,
  departureTime: string,
  route: Pick<FlightDTO, 'origin' | 'destination'> = { origin: 'BOG', destination: 'MDE' },
): FlightDTO => ({
  id,
  flightNumber,
  ...route,
  departureTime,
  arrivalTime: new Date(Date.parse(departureTime) + 55 * 60_000).toISOString(),
  basePrice: 250000,
  status: 'SCHEDULED',
  availableSeats: 100,
});

const DATE = '2099-12-20';
const RETURN_DATE = '2099-12-23';

async function fillAndSearch() {
  const user = userEvent.setup();
  await user.selectOptions(screen.getByLabelText('Origen'), 'BOG');
  await user.selectOptions(screen.getByLabelText('Destino'), 'MDE');
  fireEvent.change(screen.getByLabelText('Fecha de ida'), { target: { value: DATE } });
  await user.click(screen.getByRole('button', { name: 'Buscar vuelos' }));
}

describe('FlightsView', () => {
  afterEach(() => vi.restoreAllMocks());

  it('prompts for a search before the first one', () => {
    render(<FlightsView />);
    expect(screen.getByText(/Elige origen, destino y fecha/)).toBeInTheDocument();
  });

  it('searches and renders the cards in the received order under the route heading', async () => {
    const spy = vi.spyOn(flightsService, 'searchFlights').mockResolvedValue({
      outbound: [
        flight('a', 'SK100-1220', `${DATE}T11:00:00Z`),
        flight('b', 'SK101-1220', `${DATE}T16:30:00Z`),
      ],
      inbound: [],
    });
    render(<FlightsView />);
    await fillAndSearch();

    expect(spy).toHaveBeenCalledWith(
      { tripType: 'ONE_WAY', origin: 'BOG', destination: 'MDE', departureDate: DATE },
      expect.any(AbortSignal),
    );
    const cards = await screen.findAllByRole('article');
    expect(cards.map((c) => c.getAttribute('aria-label'))).toEqual([
      'Vuelo SK100-1220',
      'Vuelo SK101-1220',
    ]);
    expect(screen.getByRole('heading', { name: /Vuelos de ida/ })).toBeInTheDocument();
    expect(screen.getByText(/BOG → MDE/)).toBeInTheDocument();
  });

  it('shows a message when there are no flights', async () => {
    vi.spyOn(flightsService, 'searchFlights').mockResolvedValue({ outbound: [], inbound: [] });
    render(<FlightsView />);
    await fillAndSearch();
    expect(await screen.findByText(/No encontramos vuelos/)).toBeInTheDocument();
  });

  it('shows the loading state while waiting', async () => {
    vi.spyOn(flightsService, 'searchFlights').mockReturnValue(new Promise(() => undefined));
    render(<FlightsView />);
    await fillAndSearch();
    expect(screen.getByRole('status')).toHaveTextContent('Buscando vuelos');
  });

  it('shows the API error with the per-field detail', async () => {
    vi.spyOn(flightsService, 'searchFlights').mockRejectedValue(
      new ApiError(400, 'Parámetros inválidos', [
        { field: 'departureDate', message: 'La fecha no puede ser anterior a hoy' },
      ]),
    );
    render(<FlightsView />);
    await fillAndSearch();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Parámetros inválidos');
    expect(alert).toHaveTextContent('La fecha no puede ser anterior a hoy');
  });
  it('ONE_WAY renders only the outbound section', async () => {
    vi.spyOn(flightsService, 'searchFlights').mockResolvedValue({
      outbound: [flight('a', 'SK100-1220', `${DATE}T11:00:00Z`)],
      inbound: [],
    });
    render(<FlightsView />);
    await fillAndSearch();
    expect(await screen.findByRole('region', { name: /Vuelos de ida/ })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /Vuelos de vuelta/ })).not.toBeInTheDocument();
  });

  describe('ROUND_TRIP', () => {
    async function fillAndSearchRoundTrip() {
      const user = userEvent.setup();
      await user.click(screen.getByRole('radio', { name: 'Ida y vuelta' }));
      await user.selectOptions(screen.getByLabelText('Origen'), 'BOG');
      await user.selectOptions(screen.getByLabelText('Destino'), 'MDE');
      fireEvent.change(screen.getByLabelText('Fecha de ida'), { target: { value: DATE } });
      fireEvent.change(screen.getByLabelText('Fecha de regreso'), {
        target: { value: RETURN_DATE },
      });
      await user.click(screen.getByRole('button', { name: 'Buscar vuelos' }));
    }

    const back = { origin: 'MDE', destination: 'BOG' };

    it('renders two sections with their route headings and cards', async () => {
      const spy = vi.spyOn(flightsService, 'searchFlights').mockResolvedValue({
        outbound: [flight('a', 'SK100-1220', `${DATE}T11:00:00Z`)],
        inbound: [
          flight('b', 'SK200-1223', `${RETURN_DATE}T08:00:00Z`, back),
          flight('c', 'SK201-1223', `${RETURN_DATE}T19:00:00Z`, back),
        ],
      });
      render(<FlightsView />);
      await fillAndSearchRoundTrip();

      expect(spy).toHaveBeenCalledWith(
        {
          tripType: 'ROUND_TRIP',
          origin: 'BOG',
          destination: 'MDE',
          departureDate: DATE,
          returnDate: RETURN_DATE,
        },
        expect.any(AbortSignal),
      );

      const outbound = await screen.findByRole('region', { name: /Vuelos de ida/ });
      const inbound = screen.getByRole('region', { name: /Vuelos de vuelta/ });
      expect(within(outbound).getByText(/BOG → MDE/)).toBeInTheDocument();
      expect(within(inbound).getByText(/MDE → BOG/)).toBeInTheDocument();
      expect(
        within(outbound)
          .getAllByRole('article')
          .map((c) => c.getAttribute('aria-label')),
      ).toEqual(['Vuelo SK100-1220']);
      expect(
        within(inbound)
          .getAllByRole('article')
          .map((c) => c.getAttribute('aria-label')),
      ).toEqual(['Vuelo SK200-1223', 'Vuelo SK201-1223']);
    });

    it('shows the empty message per section', async () => {
      vi.spyOn(flightsService, 'searchFlights').mockResolvedValue({
        outbound: [flight('a', 'SK100-1220', `${DATE}T11:00:00Z`)],
        inbound: [],
      });
      render(<FlightsView />);
      await fillAndSearchRoundTrip();

      const outbound = await screen.findByRole('region', { name: /Vuelos de ida/ });
      const inbound = screen.getByRole('region', { name: /Vuelos de vuelta/ });
      expect(within(outbound).queryByText(/No encontramos vuelos/)).not.toBeInTheDocument();
      expect(within(inbound).getByText(/No encontramos vuelos de regreso/)).toBeInTheDocument();
    });
  });

  it('"Seleccionar" announces that seat selection is coming soon', async () => {
    vi.spyOn(flightsService, 'searchFlights').mockResolvedValue({
      outbound: [flight('a', 'SK100-1220', `${DATE}T11:00:00Z`)],
      inbound: [],
    });
    render(<FlightsView />);
    await fillAndSearch();
    await userEvent.click(await screen.findByRole('button', { name: 'Seleccionar' }));
    expect(screen.getByTestId('toast-region')).toHaveTextContent(
      'Selección de asientos disponible próximamente',
    );
  });

  describe('status simulator', () => {
    afterEach(() => vi.unstubAllEnvs());

    it('updates the card in place with the PATCH response', async () => {
      vi.stubEnv('STATUS_SIMULATOR_ENABLED', 'true');
      const a = flight('a', 'SK100-1220', `${DATE}T11:00:00Z`);
      vi.spyOn(flightsService, 'searchFlights').mockResolvedValue({ outbound: [a], inbound: [] });
      vi.spyOn(flightsService, 'updateFlightStatus').mockResolvedValue({
        ...a,
        status: 'CANCELLED',
      });
      render(<FlightsView />);
      await fillAndSearch();

      const card = await screen.findByRole('article', { name: 'Vuelo SK100-1220' });
      expect(within(card).getByRole('button', { name: 'Seleccionar' })).toBeEnabled();

      const user = userEvent.setup();
      await user.click(screen.getByText('Simulador de estado'));
      await user.selectOptions(screen.getByLabelText('Vuelo'), 'a');
      await user.selectOptions(screen.getByLabelText('Estado'), 'CANCELLED');
      await user.click(screen.getByRole('button', { name: 'Aplicar estado' }));

      expect(await within(card).findByText('Cancelado')).toBeInTheDocument();
      expect(within(card).getByRole('button', { name: 'Vuelo cancelado' })).toBeDisabled();
      expect(screen.getByLabelText('Origen')).toHaveValue('BOG');
    });

    it('is hidden when STATUS_SIMULATOR_ENABLED is not "true"', async () => {
      vi.stubEnv('STATUS_SIMULATOR_ENABLED', 'false');
      vi.spyOn(flightsService, 'searchFlights').mockResolvedValue({
        outbound: [flight('a', 'SK100-1220', `${DATE}T11:00:00Z`)],
        inbound: [],
      });
      render(<FlightsView />);
      await fillAndSearch();
      await screen.findByRole('article');
      expect(screen.queryByText('Simulador de estado')).not.toBeInTheDocument();
    });

    it('is hidden when there are no flights to change', async () => {
      vi.stubEnv('STATUS_SIMULATOR_ENABLED', 'true');
      vi.spyOn(flightsService, 'searchFlights').mockResolvedValue({ outbound: [], inbound: [] });
      render(<FlightsView />);
      await fillAndSearch();
      await screen.findByText(/No encontramos vuelos/);
      expect(screen.queryByText('Simulador de estado')).not.toBeInTheDocument();
    });
  });
});
