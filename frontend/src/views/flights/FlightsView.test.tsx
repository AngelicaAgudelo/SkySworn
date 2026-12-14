import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  FLIGHT_AVAILABILITY_CHANGED,
  FLIGHT_STATUS_CHANGED,
  type FlightDTO,
  type FlightStatus,
} from '@skysworn/shared';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { FlightsView } from './FlightsView';
import * as flightsService from '../../services/flights.service';
import { ApiError } from '../../services/api.client';
import { lastSocket } from '../../test/fakeSocket';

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

function SeatMapRoute() {
  const location = useLocation();
  return <p data-testid="seat-map-route">{`${location.pathname}${location.search}`}</p>;
}

function renderView() {
  return render(
    <MemoryRouter>
      <Routes>
        <Route path="/" element={<FlightsView />} />
        <Route path="/flights/:flightId/seats" element={<SeatMapRoute />} />
      </Routes>
    </MemoryRouter>,
  );
}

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
    renderView();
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
    renderView();
    await fillAndSearch();

    expect(spy).toHaveBeenCalledWith(
      {
        tripType: 'ONE_WAY',
        origin: 'BOG',
        destination: 'MDE',
        departureDate: DATE,
        passengers: 1,
      },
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

  it('shows a friendly empty state that suggests another date or the reverse route', async () => {
    vi.spyOn(flightsService, 'searchFlights').mockResolvedValue({ outbound: [], inbound: [] });
    renderView();
    await fillAndSearch();
    const empty = await screen.findByTestId('empty-results');
    expect(empty).toHaveTextContent(/No encontramos vuelos/);
    expect(empty).toHaveTextContent(/otra fecha/);
    expect(empty).toHaveTextContent(/invertir la ruta/);
    expect(empty.querySelector('img')).toHaveAttribute(
      'src',
      expect.stringContaining('travel-calm'),
    );
  });

  it('shows the loading state while waiting', async () => {
    vi.spyOn(flightsService, 'searchFlights').mockReturnValue(new Promise(() => undefined));
    renderView();
    await fillAndSearch();
    expect(screen.getByRole('status')).toHaveTextContent('Buscando vuelos');
    const outbound = screen.getByRole('region', { name: 'Vuelos de ida' });
    expect(within(outbound).getAllByTestId('flight-card-skeleton').length).toBeGreaterThan(0);
    expect(within(outbound).getByText(/BOG → MDE/)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Vuelos de vuelta' })).not.toBeInTheDocument();
  });

  it('shows the API error with the per-field detail', async () => {
    vi.spyOn(flightsService, 'searchFlights').mockRejectedValue(
      new ApiError(400, 'Parámetros inválidos', [
        { field: 'departureDate', message: 'La fecha no puede ser anterior a hoy' },
      ]),
    );
    renderView();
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
    renderView();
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
      renderView();
      await fillAndSearchRoundTrip();

      expect(spy).toHaveBeenCalledWith(
        {
          tripType: 'ROUND_TRIP',
          origin: 'BOG',
          destination: 'MDE',
          departureDate: DATE,
          returnDate: RETURN_DATE,
          passengers: 1,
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
      renderView();
      await fillAndSearchRoundTrip();

      const outbound = await screen.findByRole('region', { name: /Vuelos de ida/ });
      const inbound = screen.getByRole('region', { name: /Vuelos de vuelta/ });
      expect(within(outbound).queryByText(/No encontramos vuelos/)).not.toBeInTheDocument();
      expect(within(inbound).getByText(/No encontramos vuelos de regreso/)).toBeInTheDocument();
    });
  });

  describe('"Seleccionar"', () => {
    const outboundId = '11111111-1111-4111-8111-111111111111';
    const inboundId = '22222222-2222-4222-8222-222222222222';

    async function searchWith(passengers: number, tripType: 'ONE_WAY' | 'ROUND_TRIP') {
      vi.spyOn(flightsService, 'searchFlights').mockResolvedValue({
        outbound: [flight(outboundId, 'SK100-1220', `${DATE}T11:00:00Z`)],
        inbound:
          tripType === 'ROUND_TRIP'
            ? [flight(inboundId, 'SK200-1223', `${RETURN_DATE}T08:00:00Z`, back)]
            : [],
      });
      renderView();
      const user = userEvent.setup();
      if (tripType === 'ROUND_TRIP') {
        await user.click(screen.getByRole('radio', { name: 'Ida y vuelta' }));
      }
      for (let i = 1; i < passengers; i += 1) {
        await user.click(screen.getByRole('button', { name: 'Agregar un pasajero' }));
      }
      await user.selectOptions(screen.getByLabelText('Origen'), 'BOG');
      await user.selectOptions(screen.getByLabelText('Destino'), 'MDE');
      fireEvent.change(screen.getByLabelText('Fecha de ida'), { target: { value: DATE } });
      if (tripType === 'ROUND_TRIP') {
        fireEvent.change(screen.getByLabelText('Fecha de regreso'), {
          target: { value: RETURN_DATE },
        });
      }
      await user.click(screen.getByRole('button', { name: 'Buscar vuelos' }));
      return user;
    }

    const back = { origin: 'MDE', destination: 'BOG' };

    it('sends passengers in the search', async () => {
      await searchWith(3, 'ONE_WAY');
      expect(flightsService.searchFlights).toHaveBeenCalledWith(
        expect.objectContaining({ passengers: 3 }),
        expect.any(AbortSignal),
      );
    });

    it('opens the seat map of the outbound flight with passengers', async () => {
      const user = await searchWith(3, 'ONE_WAY');
      const card = await screen.findByRole('article', { name: 'Vuelo SK100-1220' });
      await user.click(within(card).getByRole('button', { name: 'Seleccionar' }));
      expect(screen.getByTestId('seat-map-route')).toHaveTextContent(
        `/flights/${outboundId}/seats?passengers=3`,
      );
    });

    it('opens the seat map of the inbound flight with passengers', async () => {
      const user = await searchWith(2, 'ROUND_TRIP');
      const card = await screen.findByRole('article', { name: 'Vuelo SK200-1223' });
      await user.click(within(card).getByRole('button', { name: 'Seleccionar' }));
      expect(screen.getByTestId('seat-map-route')).toHaveTextContent(
        `/flights/${inboundId}/seats?passengers=2`,
      );
    });
  });

  describe('passengers stepper after a search', () => {
    const roomy = { ...flight('roomy', 'SK011-1220', `${DATE}T10:15:00Z`), availableSeats: 96 };
    const almostFull = {
      ...flight('almost', 'SK013-1220', `${DATE}T19:45:00Z`),
      availableSeats: 4,
    };

    function mockSeatAwareSearch() {
      return vi.spyOn(flightsService, 'searchFlights').mockImplementation(async (query) => ({
        outbound: [roomy, almostFull].filter((f) => f.availableSeats >= (query.passengers ?? 1)),
        inbound: [],
      }));
    }

    async function setPassengers(user: ReturnType<typeof userEvent.setup>, passengers: number) {
      for (let i = 1; i < passengers; i += 1) {
        await user.click(screen.getByRole('button', { name: 'Agregar un pasajero' }));
      }
    }

    async function fillRoute(user: ReturnType<typeof userEvent.setup>) {
      await user.selectOptions(screen.getByLabelText('Origen'), 'BOG');
      await user.selectOptions(screen.getByLabelText('Destino'), 'MDE');
      fireEvent.change(screen.getByLabelText('Fecha de ida'), { target: { value: DATE } });
    }

    async function searchWithFour() {
      const spy = mockSeatAwareSearch();
      renderView();
      const user = userEvent.setup();
      await setPassengers(user, 4);
      await fillRoute(user);
      await user.click(screen.getByRole('button', { name: 'Buscar vuelos' }));
      expect(await screen.findByRole('article', { name: 'Vuelo SK013-1220' })).toBeInTheDocument();
      return { spy, user };
    }

    it('re-runs the search with the new count: raising 4 to 5 drops the 4-seat flight', async () => {
      const { spy, user } = await searchWithFour();
      await user.click(screen.getByRole('button', { name: 'Agregar un pasajero' }));

      expect(spy).toHaveBeenLastCalledWith(
        expect.objectContaining({ passengers: 5 }),
        expect.any(AbortSignal),
      );
      await waitFor(() =>
        expect(screen.queryByRole('article', { name: 'Vuelo SK013-1220' })).not.toBeInTheDocument(),
      );
      expect(screen.getByRole('article', { name: 'Vuelo SK011-1220' })).toBeInTheDocument();
      expect(screen.getByTestId('passenger-count')).toHaveTextContent('5');
    });

    it('"Seleccionar" then opens the seat map with the new count', async () => {
      const { user } = await searchWithFour();
      await user.click(screen.getByRole('button', { name: 'Agregar un pasajero' }));
      await waitFor(() =>
        expect(screen.queryByRole('article', { name: 'Vuelo SK013-1220' })).not.toBeInTheDocument(),
      );
      const card = screen.getByRole('article', { name: 'Vuelo SK011-1220' });
      await user.click(within(card).getByRole('button', { name: 'Seleccionar' }));
      expect(screen.getByTestId('seat-map-route')).toHaveTextContent(
        '/flights/roomy/seats?passengers=5',
      );
    });

    it('lowering the count brings the 4-seat flight back', async () => {
      const { user } = await searchWithFour();
      await user.click(screen.getByRole('button', { name: 'Agregar un pasajero' }));
      await waitFor(() =>
        expect(screen.queryByRole('article', { name: 'Vuelo SK013-1220' })).not.toBeInTheDocument(),
      );
      await user.click(screen.getByRole('button', { name: 'Quitar un pasajero' }));
      expect(await screen.findByRole('article', { name: 'Vuelo SK013-1220' })).toBeInTheDocument();
    });

    it('re-runs a search that is still loading so a stale count never lands', async () => {
      const spy = vi
        .spyOn(flightsService, 'searchFlights')
        .mockReturnValueOnce(new Promise(() => undefined))
        .mockResolvedValueOnce({ outbound: [roomy], inbound: [] });
      renderView();
      const user = userEvent.setup();
      await fillRoute(user);
      await user.click(screen.getByRole('button', { name: 'Buscar vuelos' }));
      await user.click(screen.getByRole('button', { name: 'Agregar un pasajero' }));

      expect(spy).toHaveBeenCalledTimes(2);
      expect(spy.mock.calls[0][1]?.aborted).toBe(true);
      expect(spy).toHaveBeenLastCalledWith(
        expect.objectContaining({ passengers: 2 }),
        expect.any(AbortSignal),
      );
      expect(await screen.findByRole('article', { name: 'Vuelo SK011-1220' })).toBeInTheDocument();
    });

    it('does not search when the stepper changes before the first search', async () => {
      const spy = mockSeatAwareSearch();
      renderView();
      const user = userEvent.setup();
      await fillRoute(user);
      await setPassengers(user, 3);
      expect(spy).not.toHaveBeenCalled();
      expect(screen.getByText(/Elige origen, destino y fecha/)).toBeInTheDocument();
    });

    it('does not search after a failed search', async () => {
      const spy = vi
        .spyOn(flightsService, 'searchFlights')
        .mockRejectedValue(new ApiError(503, 'Servicio no disponible'));
      renderView();
      const user = userEvent.setup();
      await fillRoute(user);
      await user.click(screen.getByRole('button', { name: 'Buscar vuelos' }));
      await screen.findByRole('alert');
      await user.click(screen.getByRole('button', { name: 'Agregar un pasajero' }));
      expect(spy).toHaveBeenCalledTimes(1);
    });

    it('does not search with an invalid form and drops the results that no longer match the count', async () => {
      const { spy, user } = await searchWithFour();
      await user.selectOptions(screen.getByLabelText('Destino'), 'BOG');
      await user.click(screen.getByRole('button', { name: 'Agregar un pasajero' }));

      expect(spy).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('article')).not.toBeInTheDocument();
      expect(screen.getByText(/Elige origen, destino y fecha/)).toBeInTheDocument();
    });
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
      renderView();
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
      renderView();
      await fillAndSearch();
      await screen.findByRole('article');
      expect(screen.queryByText('Simulador de estado')).not.toBeInTheDocument();
    });

    it('is hidden when there are no flights to change', async () => {
      vi.stubEnv('STATUS_SIMULATOR_ENABLED', 'true');
      vi.spyOn(flightsService, 'searchFlights').mockResolvedValue({ outbound: [], inbound: [] });
      renderView();
      await fillAndSearch();
      await screen.findByText(/No encontramos vuelos/);
      expect(screen.queryByText('Simulador de estado')).not.toBeInTheDocument();
    });
  });

  describe('realtime', () => {
    afterEach(() => vi.useRealTimers());

    const sendStatus = (flightId: string, status: FlightStatus) =>
      act(() =>
        lastSocket().serverSend(FLIGHT_STATUS_CHANGED, {
          flightId,
          status,
          updatedAt: '2099-12-20T10:00:00.000Z',
        }),
      );
    const reconnect = () =>
      act(() => {
        lastSocket().serverSend('connect');
        lastSocket().serverSend('disconnect', 'transport close');
        lastSocket().serverSend('connect');
      });

    async function searchOneWay(flights: FlightDTO[]) {
      const spy = vi
        .spyOn(flightsService, 'searchFlights')
        .mockResolvedValue({ outbound: flights, inbound: [] });
      renderView();
      await fillAndSearch();
      await screen.findAllByRole('article');
      return spy;
    }

    it('updates the card in place, highlights it and announces the change', async () => {
      await searchOneWay([
        flight('a', 'SK100-1220', `${DATE}T11:00:00Z`),
        flight('b', 'SK101-1220', `${DATE}T16:30:00Z`),
      ]);

      sendStatus('b', 'CANCELLED');

      const card = screen.getByRole('article', { name: 'Vuelo SK101-1220' });
      expect(within(card).getByText('Cancelado')).toBeInTheDocument();
      expect(within(card).getByRole('button', { name: 'Vuelo cancelado' })).toBeDisabled();
      expect(card).toHaveAttribute('data-highlighted', 'true');
      expect(screen.getByRole('article', { name: 'Vuelo SK100-1220' })).not.toHaveAttribute(
        'data-highlighted',
      );
      expect(screen.getByTestId('toast-region')).toHaveAttribute('aria-live', 'polite');
      expect(screen.getByTestId('toast-region')).toHaveTextContent(
        'Vuelo SK101-1220 ahora está Cancelado',
      );
    });

    it('a purchase that sells a flight out announces it and hides the card at 0 seats (HU3 S4, Q16)', async () => {
      await searchOneWay([
        flight('a', 'SK100-1220', `${DATE}T11:00:00Z`),
        flight('b', 'SK101-1220', `${DATE}T16:30:00Z`),
      ]);

      sendStatus('b', 'SOLD_OUT');
      expect(
        within(screen.getByRole('article', { name: 'Vuelo SK101-1220' })).getByText('Agotado'),
      ).toBeInTheDocument();
      expect(screen.getByTestId('toast-region')).toHaveTextContent(
        'Vuelo SK101-1220 ahora está Agotado',
      );

      act(() =>
        lastSocket().serverSend(FLIGHT_AVAILABILITY_CHANGED, { flightId: 'b', availableSeats: 0 }),
      );
      expect(screen.queryByRole('article', { name: 'Vuelo SK101-1220' })).not.toBeInTheDocument();
      expect(screen.getByRole('article', { name: 'Vuelo SK100-1220' })).toBeInTheDocument();
    });

    it('updates a flight in the return section', async () => {
      vi.spyOn(flightsService, 'searchFlights').mockResolvedValue({
        outbound: [flight('a', 'SK100-1220', `${DATE}T11:00:00Z`)],
        inbound: [
          flight('r', 'SK200-1223', `${RETURN_DATE}T08:00:00Z`, {
            origin: 'MDE',
            destination: 'BOG',
          }),
        ],
      });
      renderView();
      const user = userEvent.setup();
      await user.click(screen.getByRole('radio', { name: 'Ida y vuelta' }));
      await user.selectOptions(screen.getByLabelText('Origen'), 'BOG');
      await user.selectOptions(screen.getByLabelText('Destino'), 'MDE');
      fireEvent.change(screen.getByLabelText('Fecha de ida'), { target: { value: DATE } });
      fireEvent.change(screen.getByLabelText('Fecha de regreso'), {
        target: { value: RETURN_DATE },
      });
      await user.click(screen.getByRole('button', { name: 'Buscar vuelos' }));
      const inbound = await screen.findByRole('region', { name: /Vuelos de vuelta/ });

      sendStatus('r', 'DELAYED');

      expect(within(inbound).getByText('Retrasado')).toBeInTheDocument();
      expect(screen.getByLabelText('Fecha de regreso')).toHaveValue(RETURN_DATE);
    });

    it('keeps the search filters untouched', async () => {
      await searchOneWay([flight('a', 'SK100-1220', `${DATE}T11:00:00Z`)]);

      sendStatus('a', 'DELAYED');

      expect(screen.getByLabelText('Origen')).toHaveValue('BOG');
      expect(screen.getByLabelText('Destino')).toHaveValue('MDE');
      expect(screen.getByLabelText('Fecha de ida')).toHaveValue(DATE);
      expect(screen.getByRole('radio', { name: 'Solo ida' })).toBeChecked();
    });

    it('ignores events for flights that are not on screen', async () => {
      await searchOneWay([flight('a', 'SK100-1220', `${DATE}T11:00:00Z`)]);

      sendStatus('elsewhere', 'CANCELLED');

      expect(screen.getByText('A tiempo')).toBeInTheDocument();
      expect(screen.getByRole('article')).not.toHaveAttribute('data-highlighted');
      expect(screen.getByTestId('toast-region')).toBeEmptyDOMElement();
    });

    it('ignores events before the first search', () => {
      renderView();
      sendStatus('a', 'CANCELLED');
      expect(screen.getByTestId('toast-region')).toBeEmptyDOMElement();
    });

    it('the highlight fades after about 2 seconds', async () => {
      await searchOneWay([flight('a', 'SK100-1220', `${DATE}T11:00:00Z`)]);
      vi.useFakeTimers();

      sendStatus('a', 'DELAYED');
      const card = screen.getByRole('article');
      expect(card).toHaveAttribute('data-highlighted', 'true');

      act(() => vi.advanceTimersByTime(1900));
      expect(card).toHaveAttribute('data-highlighted', 'true');
      act(() => vi.advanceTimersByTime(200));
      expect(card).not.toHaveAttribute('data-highlighted');
    });

    it('re-queries with the current filters after a reconnect and keeps results on screen', async () => {
      const a = flight('a', 'SK100-1220', `${DATE}T11:00:00Z`);
      const spy = await searchOneWay([a]);
      let resolveRefresh: (value: { outbound: FlightDTO[]; inbound: FlightDTO[] }) => void = () =>
        undefined;
      spy.mockReturnValueOnce(new Promise((resolve) => (resolveRefresh = resolve)));

      reconnect();

      expect(spy).toHaveBeenCalledTimes(2);
      expect(spy).toHaveBeenLastCalledWith(
        {
          tripType: 'ONE_WAY',
          origin: 'BOG',
          destination: 'MDE',
          departureDate: DATE,
          passengers: 1,
        },
        expect.any(AbortSignal),
      );
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
      expect(screen.getByRole('article')).toBeInTheDocument();

      await act(async () =>
        resolveRefresh({ outbound: [{ ...a, status: 'SOLD_OUT' }], inbound: [] }),
      );
      expect(screen.getByText('Agotado')).toBeInTheDocument();
    });

    it('a failed refresh keeps the current results', async () => {
      const spy = await searchOneWay([flight('a', 'SK100-1220', `${DATE}T11:00:00Z`)]);
      spy.mockRejectedValueOnce(new ApiError(0, 'No se pudo conectar con el servidor'));

      reconnect();
      await act(async () => undefined);

      expect(screen.getByRole('article')).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('retries a search that failed while the server was down', async () => {
      const spy = vi
        .spyOn(flightsService, 'searchFlights')
        .mockRejectedValueOnce(new ApiError(0, 'No se pudo conectar con el servidor'))
        .mockResolvedValueOnce({
          outbound: [flight('a', 'SK100-1220', `${DATE}T11:00:00Z`)],
          inbound: [],
        });
      renderView();
      await fillAndSearch();
      await screen.findByRole('alert');

      reconnect();

      expect(await screen.findByRole('article')).toBeInTheDocument();
      expect(spy).toHaveBeenCalledTimes(2);
    });

    describe('flight.availability_changed', () => {
      const sendAvailability = (flightId: string, availableSeats: number) =>
        act(() =>
          lastSocket().serverSend(FLIGHT_AVAILABILITY_CHANGED, { flightId, availableSeats }),
        );

      it('updates the seat count in place and highlights the card, without a toast', async () => {
        await searchOneWay([
          flight('a', 'SK100-1220', `${DATE}T11:00:00Z`),
          flight('b', 'SK101-1220', `${DATE}T16:30:00Z`),
        ]);

        sendAvailability('b', 57);

        const card = screen.getByRole('article', { name: 'Vuelo SK101-1220' });
        expect(within(card).getByText('57 cupos disponibles')).toBeInTheDocument();
        expect(card).toHaveAttribute('data-highlighted', 'true');
        expect(screen.getByRole('article', { name: 'Vuelo SK100-1220' })).not.toHaveAttribute(
          'data-highlighted',
        );
        expect(screen.getByTestId('toast-region')).toBeEmptyDOMElement();
      });

      it('hides a flight whose seats fall below the passengers and brings it back (Q16)', async () => {
        vi.spyOn(flightsService, 'searchFlights').mockResolvedValue({
          outbound: [
            flight('a', 'SK100-1220', `${DATE}T11:00:00Z`),
            { ...flight('b', 'SK101-1220', `${DATE}T16:30:00Z`), availableSeats: 3 },
          ],
          inbound: [],
        });
        renderView();
        const user = userEvent.setup();
        await user.click(screen.getByRole('button', { name: 'Agregar un pasajero' }));
        await fillAndSearch();
        await screen.findByRole('article', { name: 'Vuelo SK101-1220' });

        sendAvailability('b', 1);
        expect(screen.queryByRole('article', { name: 'Vuelo SK101-1220' })).not.toBeInTheDocument();
        expect(screen.getByRole('article', { name: 'Vuelo SK100-1220' })).toBeInTheDocument();

        sendAvailability('b', 2);
        const back = screen.getByRole('article', { name: 'Vuelo SK101-1220' });
        expect(within(back).getByText('2 cupos disponibles')).toBeInTheDocument();
        expect(within(back).getByRole('button', { name: 'Seleccionar' })).toBeEnabled();
      });

      it('shows the empty state when the only flight runs out of seats', async () => {
        await searchOneWay([flight('a', 'SK100-1220', `${DATE}T11:00:00Z`)]);

        sendAvailability('a', 0);

        expect(screen.queryByRole('article')).not.toBeInTheDocument();
        expect(
          screen.getByText('No encontramos vuelos para esta ruta y fecha.'),
        ).toBeInTheDocument();
      });

      it('updates a flight in the return section', async () => {
        vi.spyOn(flightsService, 'searchFlights').mockResolvedValue({
          outbound: [flight('a', 'SK100-1220', `${DATE}T11:00:00Z`)],
          inbound: [
            flight('r', 'SK200-1223', `${RETURN_DATE}T08:00:00Z`, {
              origin: 'MDE',
              destination: 'BOG',
            }),
          ],
        });
        renderView();
        const user = userEvent.setup();
        await user.click(screen.getByRole('radio', { name: 'Ida y vuelta' }));
        await user.selectOptions(screen.getByLabelText('Origen'), 'BOG');
        await user.selectOptions(screen.getByLabelText('Destino'), 'MDE');
        fireEvent.change(screen.getByLabelText('Fecha de ida'), { target: { value: DATE } });
        fireEvent.change(screen.getByLabelText('Fecha de regreso'), {
          target: { value: RETURN_DATE },
        });
        await user.click(screen.getByRole('button', { name: 'Buscar vuelos' }));
        const inbound = await screen.findByRole('region', { name: /Vuelos de vuelta/ });

        sendAvailability('r', 12);

        expect(within(inbound).getByText('12 cupos disponibles')).toBeInTheDocument();
      });

      it('ignores flights that are not on screen and events before the first search', async () => {
        renderView();
        sendAvailability('a', 0);
        expect(screen.queryByRole('article')).not.toBeInTheDocument();

        vi.spyOn(flightsService, 'searchFlights').mockResolvedValue({
          outbound: [flight('a', 'SK100-1220', `${DATE}T11:00:00Z`)],
          inbound: [],
        });
        await fillAndSearch();
        await screen.findByRole('article');

        sendAvailability('elsewhere', 0);

        const card = screen.getByRole('article');
        expect(within(card).getByText('100 cupos disponibles')).toBeInTheDocument();
        expect(card).not.toHaveAttribute('data-highlighted');
      });
    });

    it('does not query on reconnect before any search', () => {
      const spy = vi.spyOn(flightsService, 'searchFlights');
      renderView();
      reconnect();
      expect(spy).not.toHaveBeenCalled();
    });
  });
});
