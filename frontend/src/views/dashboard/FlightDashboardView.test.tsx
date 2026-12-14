import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { FlightStatus, type FlightOccupancyMetricsDTO } from '@skysworn/shared';
import { ApiError } from '../../services/api.client';
import * as flightsService from '../../services/flights.service';
import { FLIGHT_ID } from '../../test/seatMap';
import { FlightDashboardView } from './FlightDashboardView';

/** 120 seats: Business 18 (5 booked, 2 locked), Economy 102 (21 booked, 1 locked). */
function buildMetrics(
  flight: Partial<FlightOccupancyMetricsDTO['flight']> = {},
): FlightOccupancyMetricsDTO {
  return {
    flight: {
      id: FLIGHT_ID,
      flightNumber: 'SK013-1215',
      origin: 'BOG',
      destination: 'MDE',
      departureTime: '2026-12-16T00:45:00Z',
      arrivalTime: '2026-12-16T01:50:00Z',
      status: FlightStatus.SCHEDULED,
      ...flight,
    },
    summary: {
      total: 120,
      available: 91,
      locked: 3,
      booked: 26,
      occupancyRate: 21.7,
      activeDemandRate: 24.2,
    },
    byCabin: {
      BUSINESS: { total: 18, available: 11, locked: 2, booked: 5 },
      ECONOMY: { total: 102, available: 80, locked: 1, booked: 21 },
    },
    seats: [],
    serverTime: '2026-12-13T10:00:00.000Z',
  };
}

const EMPTY_FLIGHT: FlightOccupancyMetricsDTO = {
  ...buildMetrics(),
  summary: { total: 0, available: 0, locked: 0, booked: 0, occupancyRate: 0, activeDemandRate: 0 },
  byCabin: {
    BUSINESS: { total: 0, available: 0, locked: 0, booked: 0 },
    ECONOMY: { total: 0, available: 0, locked: 0, booked: 0 },
  },
};

function renderView(flightId = FLIGHT_ID) {
  return render(
    <MemoryRouter initialEntries={[`/flights/${flightId}/dashboard`]}>
      <Routes>
        <Route path="/" element={<p>Búsqueda</p>} />
        <Route path="/flights/:flightId/dashboard" element={<FlightDashboardView />} />
      </Routes>
    </MemoryRouter>,
  );
}

const normalize = (s: string | null) => (s ?? '').replace(/\s/g, ' ');
const kpi = (id: string) => normalize(screen.getByTestId(id).textContent);
const kpiCount = (id: string) =>
  within(screen.getByTestId(id)).getByTestId('kpi-count').textContent;

function segments(bar: HTMLElement) {
  return Array.from(bar.querySelectorAll<HTMLElement>('[data-segment]')).map((el) => ({
    state: el.dataset.segment,
    width: parseFloat(el.style.width),
    className: el.className,
  }));
}

async function showDashboard(metrics = buildMetrics()) {
  vi.spyOn(flightsService, 'getFlightMetrics').mockResolvedValue(metrics);
  renderView();
  await screen.findByRole('heading', { name: 'Ocupación del vuelo' });
}

describe('FlightDashboardView', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows a loading skeleton while the metrics arrive, then the dashboard', async () => {
    let resolve!: (value: FlightOccupancyMetricsDTO) => void;
    const spy = vi
      .spyOn(flightsService, 'getFlightMetrics')
      .mockReturnValue(new Promise((r) => (resolve = r)));
    renderView();

    expect(spy).toHaveBeenCalledWith(FLIGHT_ID, expect.any(AbortSignal));
    expect(screen.getByTestId('dashboard-skeleton')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Cargando ocupación…');

    resolve(buildMetrics());

    expect(await screen.findByRole('heading', { name: 'Ocupación del vuelo' })).toBeInTheDocument();
    expect(screen.queryByTestId('dashboard-skeleton')).not.toBeInTheDocument();
  });

  it('heads the page with the flight number, route, local schedule and status', async () => {
    await showDashboard();
    const summary = screen.getByTestId('dashboard-flight-summary');
    expect(summary).toHaveTextContent('SK013-1215');
    expect(summary).toHaveTextContent('BOG → MDE');
    expect(normalize(summary.textContent)).toMatch(/19:45.20:50 \(hora Colombia\)/);
    expect(within(summary).getByText('A tiempo')).toBeInTheDocument();
  });

  it('names the browser tab and restores the previous title on leave', async () => {
    document.title = 'SkySworn';
    vi.spyOn(flightsService, 'getFlightMetrics').mockResolvedValue(buildMetrics());
    const { unmount } = renderView();
    await screen.findByRole('heading', { name: 'Ocupación del vuelo' });
    expect(document.title).toBe('SkySworn — Ocupación');
    unmount();
    expect(document.title).toBe('SkySworn');
  });

  it('shows the counts and the es-CO percentages in the KPI cards', async () => {
    await showDashboard();
    expect(kpi('kpi-available')).toContain('Disponibles');
    expect(kpiCount('kpi-available')).toBe('91');
    expect(kpi('kpi-available')).toContain('75,8 %');
    expect(kpi('kpi-locked')).toContain('Bloqueados');
    expect(kpiCount('kpi-locked')).toBe('3');
    expect(kpi('kpi-booked')).toContain('Ocupados');
    expect(kpiCount('kpi-booked')).toBe('26');
    expect(kpi('kpi-occupancy')).toContain('Ocupación confirmada');
    expect(kpi('kpi-occupancy')).toContain('21,7 %');
    expect(kpi('kpi-occupancy')).toContain('Demanda activa');
    expect(kpi('kpi-occupancy')).toContain('24,2 %');
  });

  it('separates each percentage from its sign with a thin no-break space', async () => {
    await showDashboard();
    expect(screen.getByTestId('kpi-occupancy').textContent).toContain('21,7\u202F%');
  });

  it('draws the global bar booked → locked → available with the seat map tokens and a full label', async () => {
    await showDashboard();
    const bar = screen.getByRole('img', {
      name: 'Ocupación total: 26 ocupados, 3 bloqueados y 91 disponibles de 120 asientos',
    });
    const parts = segments(bar);
    expect(parts.map((p) => p.state)).toEqual(['booked', 'locked', 'available']);
    expect(parts[0].width).toBeCloseTo((26 / 120) * 100);
    expect(parts[1].width).toBeCloseTo((3 / 120) * 100);
    expect(parts[2].width).toBeCloseTo((91 / 120) * 100);
    expect(parts[0].className).toContain('bg-sw-neutral');
    expect(parts[1].className).toContain('bg-sw-peach');
    expect(parts[2].className).toContain('bg-sw-ivory');
  });

  it('shows a legend in the same order and with the same tokens as the bars', async () => {
    await showDashboard();
    const legend = screen.getByRole('list', { name: 'Leyenda de ocupación' });
    const items = within(legend).getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual(['Ocupados', 'Bloqueados', 'Disponibles']);
    const swatches = items.map((li) => li.querySelector('[aria-hidden="true"]')!.className);
    expect(swatches[0]).toContain('bg-sw-neutral');
    expect(swatches[1]).toContain('bg-sw-peach');
    expect(swatches[2]).toContain('bg-sw-ivory');
  });

  it('breaks the occupancy down by cabin with its own counts and bar', async () => {
    await showDashboard();
    const business = screen.getByRole('region', { name: 'Business' });
    const economy = screen.getByRole('region', { name: 'Economy' });

    expect(normalize(business.textContent)).toContain('18 asientos');
    expect(within(business).getByTestId('cabin-available')).toHaveTextContent('11');
    expect(within(business).getByTestId('cabin-locked')).toHaveTextContent('2');
    expect(within(business).getByTestId('cabin-booked')).toHaveTextContent('5');
    expect(
      within(business).getByRole('img', {
        name: 'Business: 5 ocupados, 2 bloqueados y 11 disponibles de 18 asientos',
      }),
    ).toBeInTheDocument();

    expect(normalize(economy.textContent)).toContain('102 asientos');
    expect(within(economy).getByTestId('cabin-available')).toHaveTextContent('80');
    expect(within(economy).getByTestId('cabin-locked')).toHaveTextContent('1');
    expect(within(economy).getByTestId('cabin-booked')).toHaveTextContent('21');
    expect(
      within(economy).getByRole('img', {
        name: 'Economy: 21 ocupados, 1 bloqueado y 80 disponibles de 102 asientos',
      }),
    ).toBeInTheDocument();
  });

  it('draws no segment for a state with no seats', async () => {
    await showDashboard({
      ...buildMetrics(),
      byCabin: {
        BUSINESS: { total: 18, available: 0, locked: 0, booked: 18 },
        ECONOMY: { total: 102, available: 80, locked: 1, booked: 21 },
      },
    });
    const bar = within(screen.getByRole('region', { name: 'Business' })).getByRole('img');
    expect(segments(bar).map((p) => p.state)).toEqual(['booked']);
    expect(segments(bar)[0].width).toBe(100);
  });

  it('shows zeros and empty bars for a flight without seats', async () => {
    await showDashboard(EMPTY_FLIGHT);
    expect(kpi('kpi-available')).toContain('0,0 %');
    expect(kpi('kpi-occupancy')).toContain('0,0 %');
    const bar = screen.getByRole('img', {
      name: 'Ocupación total: 0 ocupados, 0 bloqueados y 0 disponibles de 0 asientos',
    });
    expect(segments(bar)).toEqual([]);
  });

  it('links to the seat map for one passenger and back to the flights', async () => {
    await showDashboard();
    expect(screen.getByRole('link', { name: 'Ver mapa de asientos' })).toHaveAttribute(
      'href',
      `/flights/${FLIGHT_ID}/seats?passengers=1`,
    );
    await userEvent.click(screen.getByRole('link', { name: 'Volver a vuelos' }));
    expect(screen.getByText('Búsqueda')).toBeInTheDocument();
  });

  it.each([
    [FlightStatus.SOLD_OUT, 'Este vuelo está agotado', 'Agotado'],
    [FlightStatus.CANCELLED, 'Este vuelo fue cancelado', 'Cancelado'],
  ])('a %s flight shows its banner with a way back to the search', async (status, text, badge) => {
    await showDashboard(buildMetrics({ status }));
    const banner = screen.getByRole('status');
    expect(banner).toHaveTextContent(text);
    expect(
      within(screen.getByTestId('dashboard-flight-summary')).getByText(badge),
    ).toBeInTheDocument();
    await userEvent.click(within(banner).getByRole('link', { name: 'Volver a la búsqueda' }));
    expect(screen.getByText('Búsqueda')).toBeInTheDocument();
  });

  it.each([FlightStatus.SCHEDULED, FlightStatus.DELAYED])(
    'a %s flight shows no banner',
    async (status) => {
      await showDashboard(buildMetrics({ status }));
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
      expect(screen.queryByText(/Este vuelo/)).not.toBeInTheDocument();
    },
  );

  it.each([
    [404, 'Vuelo no encontrado'],
    [400, 'flightId debe ser un UUID v4'],
  ])(
    'answers a %i with "Vuelo no encontrado" and a way back, without retrying',
    async (status, message) => {
      vi.spyOn(flightsService, 'getFlightMetrics').mockRejectedValue(new ApiError(status, message));
      renderView();

      expect(
        await screen.findByRole('heading', { name: 'Vuelo no encontrado' }),
      ).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole('link', { name: 'Volver a vuelos' }));
      expect(screen.getByText('Búsqueda')).toBeInTheDocument();
    },
  );

  it.each([
    [503, 'Servicio no disponible temporalmente, intenta de nuevo en un momento'],
    [0, 'No se pudo conectar con el servidor'],
  ])('shows the %i error and retries on demand until it loads', async (status, message) => {
    const spy = vi
      .spyOn(flightsService, 'getFlightMetrics')
      .mockRejectedValueOnce(new ApiError(status, message))
      .mockResolvedValueOnce(buildMetrics());
    renderView();

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.queryByRole('heading', { name: 'Vuelo no encontrado' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByRole('heading', { name: 'Ocupación del vuelo' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(2);
  });
});
