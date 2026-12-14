import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import {
  computeOccupancyMetrics,
  FLIGHT_JOIN,
  FLIGHT_STATUS_CHANGED,
  FlightStatus,
  SEAT_BOOKED,
  SEAT_LOCKED,
  SEAT_RELEASED,
  SeatClass,
  SeatStatus,
  type CabinMetricsDTO,
  type DashboardSeatStateDTO,
  type FlightOccupancyMetricsDTO,
} from '@skysworn/shared';
import { ApiError } from '../../services/api.client';
import * as flightsService from '../../services/flights.service';
import { lastSocket, type FakeSocket } from '../../test/fakeSocket';
import { FLIGHT_ID } from '../../test/seatMap';
import { FlightDashboardView } from './FlightDashboardView';

const ROW_LETTERS = 'ABCDEF';

/** Seats in booked → locked → available order per cabin, numbered six per row from 1A. */
function seatsFor(byCabin: Record<SeatClass, CabinMetricsDTO>): DashboardSeatStateDTO[] {
  const seats: DashboardSeatStateDTO[] = [];
  for (const seatClass of [SeatClass.BUSINESS, SeatClass.ECONOMY]) {
    const { booked, locked, available } = byCabin[seatClass];
    const statuses = [
      ...Array<SeatStatus>(booked).fill(SeatStatus.BOOKED),
      ...Array<SeatStatus>(locked).fill(SeatStatus.LOCKED),
      ...Array<SeatStatus>(available).fill(SeatStatus.AVAILABLE),
    ];
    for (const status of statuses) {
      const n = seats.length;
      seats.push({
        id: `seat-${n + 1}`,
        seatNumber: `${Math.floor(n / 6) + 1}${ROW_LETTERS[n % 6]}`,
        seatClass,
        status,
        lockExpiresAt: status === SeatStatus.LOCKED ? FAR_EXPIRY : null,
      });
    }
  }
  return seats;
}

const FAR_EXPIRY = '2099-12-20T10:05:00.000Z';

/** The server answer for these seats: the counts come from the same shared formula. */
function metricsFor(
  seats: DashboardSeatStateDTO[],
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
    ...computeOccupancyMetrics(seats),
    seats,
    serverTime: '2026-12-13T10:00:00.000Z',
  };
}

const DEFAULT_CABINS: Record<SeatClass, CabinMetricsDTO> = {
  BUSINESS: { total: 18, available: 11, locked: 2, booked: 5 },
  ECONOMY: { total: 102, available: 80, locked: 1, booked: 21 },
};

/** 120 seats: Business 18 (5 booked, 2 locked), Economy 102 (21 booked, 1 locked). */
function buildMetrics(
  flight: Partial<FlightOccupancyMetricsDTO['flight']> = {},
  byCabin = DEFAULT_CABINS,
): FlightOccupancyMetricsDTO {
  return metricsFor(seatsFor(byCabin), flight);
}

const EMPTY_FLIGHT: FlightOccupancyMetricsDTO = metricsFor([]);

/** The server acknowledges the room join; the dashboard asks for its photo only then (D1). */
function joinRoom(socket: FakeSocket = lastSocket()) {
  act(() => {
    socket.serverSend('connect');
    socket.serverAck(FLIGHT_JOIN, true);
  });
}

function renderView(flightId = FLIGHT_ID, { join = true } = {}) {
  const view = render(
    <MemoryRouter initialEntries={[`/flights/${flightId}/dashboard`]}>
      <Routes>
        <Route path="/" element={<p>Búsqueda</p>} />
        <Route path="/flights/:flightId/dashboard" element={<FlightDashboardView />} />
      </Routes>
    </MemoryRouter>,
  );
  if (join) joinRoom();
  return view;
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
    expect(kpi('kpi-occupancy')).not.toContain('Demanda activa');
    expect(kpi('kpi-demand')).toContain('Demanda activa');
    expect(kpi('kpi-demand')).toContain('24,2 %');
  });

  it('puts the global bar with the active demand in its own row, outside the KPI cards', async () => {
    await showDashboard();
    const bar = screen.getByRole('img', { name: /^Ocupación total: / });
    expect(screen.getByTestId('kpi-demand')).toContainElement(bar);
    for (const id of ['kpi-available', 'kpi-locked', 'kpi-booked', 'kpi-occupancy']) {
      expect(screen.getByTestId(id)).not.toContainElement(bar);
    }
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
    await showDashboard(
      buildMetrics(
        {},
        {
          BUSINESS: { total: 18, available: 0, locked: 0, booked: 18 },
          ECONOMY: { total: 102, available: 80, locked: 1, booked: 21 },
        },
      ),
    );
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

describe('FlightDashboardView in real time', () => {
  afterEach(() => vi.restoreAllMocks());

  const LOCKED_BY = 'f'.repeat(64);

  function liveSeats(): DashboardSeatStateDTO[] {
    const seat = (
      id: string,
      seatNumber: string,
      seatClass: SeatClass,
      status: SeatStatus,
    ): DashboardSeatStateDTO => ({
      id,
      seatNumber,
      seatClass,
      status,
      lockExpiresAt: status === SeatStatus.LOCKED ? FAR_EXPIRY : null,
    });
    return [
      seat('s-1a', '1A', SeatClass.BUSINESS, SeatStatus.AVAILABLE),
      seat('s-1b', '1B', SeatClass.BUSINESS, SeatStatus.LOCKED),
      seat('s-2c', '2C', SeatClass.ECONOMY, SeatStatus.AVAILABLE),
      seat('s-10a', '10A', SeatClass.ECONOMY, SeatStatus.BOOKED),
    ];
  }

  /** 4 seats: 2 available, 1 locked, 1 booked. */
  const liveMetrics = (flight: Partial<FlightOccupancyMetricsDTO['flight']> = {}) =>
    metricsFor(liveSeats(), flight);

  const lockEvent = (seatId: string, lockExpiresAt = FAR_EXPIRY) => ({
    flightId: FLIGHT_ID,
    seatId,
    lockedBy: LOCKED_BY,
    lockExpiresAt,
  });

  function send(event: string, payload: unknown) {
    act(() => lastSocket().serverSend(event, payload));
  }

  async function showLive(metrics = liveMetrics()) {
    const spy = vi.spyOn(flightsService, 'getFlightMetrics').mockResolvedValue(metrics);
    renderView();
    await screen.findByRole('heading', { name: 'Ocupación del vuelo' });
    return spy;
  }

  const counts = () => ({
    available: kpiCount('kpi-available'),
    locked: kpiCount('kpi-locked'),
    booked: kpiCount('kpi-booked'),
  });
  const feed = () => screen.getByRole('list', { name: 'Actividad reciente' });
  const feedTexts = () =>
    within(feed())
      .queryAllByRole('listitem')
      .map((li) => normalize(li.querySelector('[data-feed-text]')?.textContent ?? null));
  const indicator = () => screen.getByTestId('connection-indicator');

  it('waits for the server to confirm the room join before asking for the metrics (D1)', async () => {
    const spy = vi.spyOn(flightsService, 'getFlightMetrics').mockResolvedValue(liveMetrics());
    renderView(FLIGHT_ID, { join: false });

    act(() => lastSocket().serverSend('connect'));
    expect(spy).not.toHaveBeenCalled();
    expect(screen.getByTestId('dashboard-skeleton')).toBeInTheDocument();

    act(() => lastSocket().serverAck(FLIGHT_JOIN, true));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('heading', { name: 'Ocupación del vuelo' })).toBeInTheDocument();
  });

  it('derives the KPIs from the seats and starts with an empty feed, live', async () => {
    await showLive();
    expect(counts()).toEqual({ available: '2', locked: '1', booked: '1' });
    expect(kpi('kpi-occupancy')).toContain('25,0 %');
    expect(feedTexts()).toEqual([]);
    expect(feed()).toHaveAttribute('aria-live', 'polite');
    expect(indicator()).toHaveTextContent('En vivo');
  });

  it('shows a lock at once: one more locked, one less available, and a feed entry with the time', async () => {
    await showLive();
    send(SEAT_LOCKED, lockEvent('s-1a'));

    expect(counts()).toEqual({ available: '1', locked: '2', booked: '1' });
    expect(kpi('kpi-demand')).toContain('75,0 %');
    expect(feedTexts()).toEqual(['Asiento 1A bloqueado']);
    expect(within(feed()).getByRole('listitem').textContent).toMatch(/\d{2}:\d{2}:\d{2}/);
    expect(
      within(screen.getByRole('region', { name: 'Business' })).getByTestId('cabin-locked'),
    ).toHaveTextContent('2');
    expect(document.body.textContent).not.toContain(LOCKED_BY);
  });

  it.each([
    ['MANUAL', 'Asiento 1B liberado manualmente'],
    ['EXPIRED', 'Asiento 1B liberado por tiempo expirado'],
  ])('frees a seat released %s', async (reason, text) => {
    await showLive();
    send(SEAT_RELEASED, { flightId: FLIGHT_ID, seatId: 's-1b', reason });
    expect(counts()).toEqual({ available: '3', locked: '0', booked: '1' });
    expect(feedTexts()).toEqual([text]);
  });

  it('books seats from available and locked and updates the occupancy rate', async () => {
    await showLive();
    send(SEAT_BOOKED, { flightId: FLIGHT_ID, seatIds: ['s-1b', 's-1a'] });
    expect(counts()).toEqual({ available: '1', locked: '0', booked: '3' });
    expect(kpi('kpi-occupancy')).toContain('75,0 %');
    expect(feedTexts()).toEqual(['Asientos 1A, 1B confirmados']);
  });

  it('applies a repeated event once and never revives a booked seat', async () => {
    await showLive();
    send(SEAT_LOCKED, lockEvent('s-1a'));
    send(SEAT_LOCKED, lockEvent('s-1a'));
    send(SEAT_BOOKED, { flightId: FLIGHT_ID, seatIds: ['s-1a'] });
    send(SEAT_BOOKED, { flightId: FLIGHT_ID, seatIds: ['s-1a'] });
    send(SEAT_RELEASED, { flightId: FLIGHT_ID, seatId: 's-1a', reason: 'EXPIRED' });

    expect(counts()).toEqual({ available: '1', locked: '1', booked: '2' });
    expect(feedTexts()).toEqual(['Asiento 1A confirmado', 'Asiento 1A bloqueado']);
  });

  it('ignores events of another flight and of unknown seats (A9)', async () => {
    await showLive();
    send(SEAT_LOCKED, { ...lockEvent('s-1a'), flightId: '22222222-2222-4222-8222-222222222222' });
    send(SEAT_LOCKED, lockEvent('s-unknown'));
    expect(counts()).toEqual({ available: '2', locked: '1', booked: '1' });
    expect(feedTexts()).toEqual([]);
  });

  it.each([
    [FlightStatus.SOLD_OUT, 'Agotado', 'Este vuelo está agotado'],
    [FlightStatus.CANCELLED, 'Cancelado', 'Este vuelo fue cancelado'],
  ])('moves the badge and shows the banner live on %s', async (status, badge, banner) => {
    await showLive();
    expect(screen.queryByText(banner)).not.toBeInTheDocument();

    send(FLIGHT_STATUS_CHANGED, { flightId: FLIGHT_ID, status, updatedAt: FAR_EXPIRY });

    const summary = screen.getByTestId('dashboard-flight-summary');
    expect(within(summary).getByText(badge)).toBeInTheDocument();
    expect(screen.getByText(banner)).toBeInTheDocument();
    expect(feedTexts()).toEqual([`Vuelo marcado como ${badge}`]);
  });

  it('logs a DELAYED flight in the feed without a banner', async () => {
    await showLive();
    send(FLIGHT_STATUS_CHANGED, {
      flightId: FLIGHT_ID,
      status: FlightStatus.DELAYED,
      updatedAt: FAR_EXPIRY,
    });
    expect(
      within(screen.getByTestId('dashboard-flight-summary')).getByText('Retrasado'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Este vuelo/)).not.toBeInTheDocument();
    expect(feedTexts()).toEqual(['Vuelo marcado como Retrasado']);
  });

  it('keeps the 20 newest feed entries, newest first', async () => {
    await showLive();
    for (let i = 0; i < 13; i += 1) {
      send(SEAT_LOCKED, lockEvent('s-1a'));
      send(SEAT_RELEASED, { flightId: FLIGHT_ID, seatId: 's-1a', reason: 'MANUAL' });
    }
    const texts = feedTexts();
    expect(texts).toHaveLength(20);
    expect(texts[0]).toBe('Asiento 1A liberado manualmente');
    expect(texts[1]).toBe('Asiento 1A bloqueado');
  });

  it('applies the events that arrive while the first photo is on its way (Q5)', async () => {
    let resolve!: (value: FlightOccupancyMetricsDTO) => void;
    vi.spyOn(flightsService, 'getFlightMetrics').mockReturnValue(new Promise((r) => (resolve = r)));
    renderView();

    // 1B is already released in the photo; 1A is locked after it was taken.
    send(SEAT_RELEASED, { flightId: FLIGHT_ID, seatId: 's-1b', reason: 'MANUAL' });
    send(SEAT_LOCKED, lockEvent('s-1a'));
    const photo = liveMetrics();
    photo.seats = photo.seats.map((s) =>
      s.id === 's-1b' ? { ...s, status: SeatStatus.AVAILABLE, lockExpiresAt: null } : s,
    );
    await act(async () => resolve(metricsFor(photo.seats)));

    expect(counts()).toEqual({ available: '2', locked: '1', booked: '1' });
    expect(feedTexts()).toEqual(['Asiento 1A bloqueado']);
  });

  it('says "Reconectando…" while the connection is lost', async () => {
    await showLive();
    act(() => lastSocket().serverSend('disconnect', 'transport close'));
    expect(indicator()).toHaveTextContent('Reconectando…');
  });

  it('re-reads the photo after a reconnect without inventing feed entries', async () => {
    const spy = await showLive();
    send(SEAT_LOCKED, lockEvent('s-1a'));
    act(() => lastSocket().serverSend('disconnect', 'transport close'));

    // While away: 1A was booked and 2C locked.
    const photo = liveSeats().map((s) =>
      s.id === 's-1a'
        ? { ...s, status: SeatStatus.BOOKED }
        : s.id === 's-2c'
          ? { ...s, status: SeatStatus.LOCKED, lockExpiresAt: FAR_EXPIRY }
          : s,
    );
    spy.mockResolvedValueOnce(metricsFor(photo));
    await act(async () => joinRoom());

    expect(spy).toHaveBeenCalledTimes(2);
    expect(counts()).toEqual({ available: '0', locked: '2', booked: '2' });
    expect(feedTexts()).toEqual(['Asiento 1A bloqueado']);
    expect(indicator()).toHaveTextContent('En vivo');
  });

  it('applies the events that arrive during the resync over the new photo (Q5)', async () => {
    const spy = await showLive();
    act(() => lastSocket().serverSend('disconnect', 'transport close'));
    let resolve!: (value: FlightOccupancyMetricsDTO) => void;
    spy.mockReturnValueOnce(new Promise((r) => (resolve = r)));
    joinRoom();

    send(SEAT_BOOKED, { flightId: FLIGHT_ID, seatIds: ['s-2c'] });
    await act(async () => resolve(liveMetrics()));

    expect(counts()).toEqual({ available: '1', locked: '1', booked: '2' });
    expect(feedTexts()).toEqual(['Asiento 2C confirmado']);
  });

  it('keeps the data when the resync fails and offers to retry (Q12)', async () => {
    const spy = await showLive();
    send(SEAT_LOCKED, lockEvent('s-1a'));
    act(() => lastSocket().serverSend('disconnect', 'transport close'));
    spy.mockRejectedValueOnce(
      new ApiError(503, 'Servicio no disponible temporalmente, intenta de nuevo en un momento'),
    );
    await act(async () => joinRoom());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No se pudo sincronizar con el servidor');
    expect(counts()).toEqual({ available: '1', locked: '2', booked: '1' });
    expect(feedTexts()).toEqual(['Asiento 1A bloqueado']);
    expect(indicator()).toHaveTextContent('Sin sincronizar');
    expect(screen.getByRole('heading', { name: 'Ocupación del vuelo' })).toBeInTheDocument();

    // Events still apply while unsynced.
    send(SEAT_RELEASED, { flightId: FLIGHT_ID, seatId: 's-1b', reason: 'MANUAL' });
    expect(counts()).toEqual({ available: '2', locked: '1', booked: '1' });

    spy.mockResolvedValueOnce(liveMetrics());
    await userEvent.click(within(alert).getByRole('button', { name: 'Reintentar' }));

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(counts()).toEqual({ available: '2', locked: '1', booked: '1' });
    expect(indicator()).toHaveTextContent('En vivo');
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it('frees a lock on its own when it runs out, and ignores the later EXPIRED (Q4, A8)', async () => {
    await showLive();
    send(SEAT_LOCKED, lockEvent('s-1a', new Date(Date.now() + 150).toISOString()));
    expect(counts().locked).toBe('2');

    expect(
      await screen.findByText('Asiento 1A liberado por tiempo expirado', undefined, {
        timeout: 2000,
      }),
    ).toBeInTheDocument();
    expect(counts()).toEqual({ available: '2', locked: '1', booked: '1' });

    send(SEAT_RELEASED, { flightId: FLIGHT_ID, seatId: 's-1a', reason: 'EXPIRED' });
    expect(feedTexts()).toEqual([
      'Asiento 1A liberado por tiempo expirado',
      'Asiento 1A bloqueado',
    ]);
  });

  it('briefly highlights the KPI cards that change, only with motion allowed to animate', async () => {
    await showLive();
    expect(screen.getByTestId('kpi-booked')).not.toHaveAttribute('data-highlighted');

    send(SEAT_LOCKED, lockEvent('s-1a'));

    for (const id of ['kpi-available', 'kpi-locked', 'kpi-demand']) {
      expect(screen.getByTestId(id)).toHaveAttribute('data-highlighted', 'true');
    }
    for (const id of ['kpi-booked', 'kpi-occupancy']) {
      expect(screen.getByTestId(id)).not.toHaveAttribute('data-highlighted');
    }
    expect(screen.getByTestId('kpi-locked').className).toMatch(/motion-safe:transition/);
    expect(screen.getByTestId('kpi-locked').className).not.toMatch(/(^|\s)transition/);
  });
});
