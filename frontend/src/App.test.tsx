import { act, render, screen } from '@testing-library/react';
import { FLIGHT_JOIN } from '@skysworn/shared';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import App from './App';
import { HEALTH_POLL_MS } from './hooks/useServiceHealth';
import * as healthService from './services/health.service';
import * as bookingsService from './services/bookings.service';
import * as flightsService from './services/flights.service';
import * as seatsService from './services/seats.service';
import { lastSocket } from './test/fakeSocket';
import { buildSeatMap, FLIGHT_ID } from './test/seatMap';
import { ApiError } from './services/api.client';

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

function mockHealthy() {
  vi.spyOn(healthService, 'getHealth').mockResolvedValue({
    status: 'ok',
    postgres: 'up',
    redis: 'up',
  });
}

describe('App', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows the brand header and the backend OK status', async () => {
    mockHealthy();
    renderAt('/');
    expect(screen.getByRole('img', { name: 'SkySworn' })).toBeInTheDocument();
    expect(await screen.findByText('Servicio disponible')).toBeInTheDocument();
  });

  it('renders the flight search view at /', async () => {
    mockHealthy();
    renderAt('/');
    expect(screen.getByRole('button', { name: 'Buscar vuelos' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Página no encontrada' })).not.toBeInTheDocument();
    expect(await screen.findByText('Servicio disponible')).toBeInTheDocument();
  });

  it('renders the not found view on an unknown route and links back to the search', async () => {
    mockHealthy();
    renderAt('/does-not-exist');
    expect(screen.getByRole('heading', { name: 'Página no encontrada' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Buscar vuelos' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('link', { name: 'Volver a la búsqueda' }));
    expect(screen.getByRole('button', { name: 'Buscar vuelos' })).toBeInTheDocument();
  });

  it('renders the seat map view at /flights/:flightId/seats', async () => {
    mockHealthy();
    vi.spyOn(seatsService, 'getSeatMap').mockResolvedValue(buildSeatMap());
    renderAt(`/flights/${FLIGHT_ID}/seats`);
    expect(await screen.findByRole('heading', { name: 'Elige tus asientos' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Buscar vuelos' })).not.toBeInTheDocument();
  });

  it('renders the checkout view at /flights/:flightId/checkout', async () => {
    mockHealthy();
    vi.spyOn(seatsService, 'getSeatMap').mockResolvedValue(buildSeatMap());
    renderAt(`/flights/${FLIGHT_ID}/checkout?passengers=1`);
    expect(
      await screen.findByRole('heading', { name: 'No tienes asientos reservados en este vuelo' }),
    ).toBeInTheDocument();
  });

  it('renders the occupancy dashboard at /flights/:flightId/dashboard', async () => {
    mockHealthy();
    vi.spyOn(flightsService, 'getFlightMetrics').mockRejectedValue(
      new ApiError(404, 'Vuelo no encontrado'),
    );
    renderAt(`/flights/${FLIGHT_ID}/dashboard`);
    act(() => {
      lastSocket().serverSend('connect');
      lastSocket().serverAck(FLIGHT_JOIN, true);
    });
    expect(await screen.findByRole('heading', { name: 'Vuelo no encontrado' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Volver a vuelos' })).toBeInTheDocument();
  });

  it('renders the ticket view at /bookings/:pnrCode', async () => {
    mockHealthy();
    vi.spyOn(bookingsService, 'getBookingByPnr').mockRejectedValue(
      new ApiError(404, 'Reserva no encontrada'),
    );
    renderAt('/bookings/ABC234');
    expect(
      await screen.findByRole('heading', { name: 'Boleto no encontrado' }),
    ).toBeInTheDocument();
  });

  it('reports when the backend is unavailable', async () => {
    vi.spyOn(healthService, 'getHealth').mockRejectedValue(
      new ApiError(0, 'No se pudo conectar con el servidor', []),
    );
    renderAt('/');
    expect(await screen.findByText('Servicio no disponible')).toBeInTheDocument();
  });

  it('shows the backend back up on the next health poll, without reloading', async () => {
    vi.useFakeTimers();
    try {
      vi.spyOn(healthService, 'getHealth')
        .mockRejectedValueOnce(new ApiError(503, 'Servicio no disponible temporalmente', []))
        .mockResolvedValue({ status: 'ok', postgres: 'up', redis: 'up' });
      renderAt('/');
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(screen.getByText('Servicio no disponible')).toBeInTheDocument();

      await act(() => vi.advanceTimersByTimeAsync(HEALTH_POLL_MS));
      expect(screen.getByText('Servicio disponible')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
