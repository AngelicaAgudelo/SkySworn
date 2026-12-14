import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import {
  FLIGHT_JOIN,
  FLIGHT_STATUS_CHANGED,
  FlightStatus,
  hashSessionId,
  SEAT_BOOKED,
  SEAT_LOCKED,
  SEAT_RELEASED,
  SeatReleaseReason,
  SeatStatus,
  type SeatDTO,
} from '@skysworn/shared';
import { SESSION_ID_STORAGE_KEY } from '../../hooks/useSessionId';
import { ApiError } from '../../services/api.client';
import { recordServerDate, resetServerClock } from '../../services/serverClock';
import * as seatsService from '../../services/seats.service';
import { lastSocket } from '../../test/fakeSocket';
import { BOOKED, buildSeatMap, FLIGHT_ID, LOCKED_BY_OTHER } from '../../test/seatMap';
import { SeatMapView } from './SeatMapView';

function CheckoutProbe() {
  const location = useLocation();
  return (
    <p>
      Checkout {location.pathname}
      {location.search}
    </p>
  );
}

function renderView(search = '') {
  return render(
    <MemoryRouter initialEntries={[`/flights/${FLIGHT_ID}/seats${search}`]}>
      <Routes>
        <Route path="/" element={<p>Búsqueda</p>} />
        <Route path="/flights/:flightId/seats" element={<SeatMapView />} />
        <Route path="/flights/:flightId/checkout" element={<CheckoutProbe />} />
      </Routes>
    </MemoryRouter>,
  );
}

const normalize = (s: string | null) => (s ?? '').replace(/\s/g, ' ');

describe('SeatMapView', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows a loading skeleton, then the flight summary, legend and cabin', async () => {
    let resolve!: (value: ReturnType<typeof buildSeatMap>) => void;
    const spy = vi
      .spyOn(seatsService, 'getSeatMap')
      .mockReturnValue(new Promise((r) => (resolve = r)));
    renderView();

    expect(spy).toHaveBeenCalledWith(FLIGHT_ID, expect.any(AbortSignal));
    expect(screen.getByTestId('seat-map-skeleton')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Cargando asientos…');

    resolve(buildSeatMap({ '4A': BOOKED }));

    expect(await screen.findByRole('heading', { name: 'Elige tus asientos' })).toBeInTheDocument();
    expect(screen.queryByTestId('seat-map-skeleton')).not.toBeInTheDocument();
    const summary = screen.getByTestId('flight-summary');
    expect(summary).toHaveTextContent('SK013-1215');
    expect(summary).toHaveTextContent('BOG → MDE');
    expect(summary).toHaveTextContent('19:45');
    expect(normalize(summary.textContent)).toContain('$ 276.000');
    expect(within(summary).getByText('A tiempo')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Leyenda de asientos' })).toBeInTheDocument();
    expect(screen.getAllByRole('group', { name: /^Fila \d+$/ })).toHaveLength(20);
    expect(screen.getByRole('button', { name: 'Asiento 4A, Economy, ocupado' })).toBeDisabled();
  });

  it('places the legend above the cabin', async () => {
    vi.spyOn(seatsService, 'getSeatMap').mockResolvedValue(buildSeatMap());
    renderView();
    const legend = await screen.findByRole('list', { name: 'Leyenda de asientos' });
    const firstRow = screen.getByRole('group', { name: 'Fila 1' });
    expect(
      legend.compareDocumentPosition(firstRow) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('explains when the flight does not exist and links back to the search', async () => {
    vi.spyOn(seatsService, 'getSeatMap').mockRejectedValue(
      new ApiError(404, 'Vuelo no encontrado'),
    );
    renderView();

    expect(await screen.findByRole('heading', { name: 'Vuelo no encontrado' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Volver a la búsqueda' }));
    expect(screen.getByText('Búsqueda')).toBeInTheDocument();
  });

  it('shows the API error and retries on demand', async () => {
    const spy = vi
      .spyOn(seatsService, 'getSeatMap')
      .mockRejectedValueOnce(
        new ApiError(503, 'Servicio no disponible temporalmente, intenta de nuevo en un momento'),
      )
      .mockResolvedValueOnce(buildSeatMap());
    renderView();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Servicio no disponible temporalmente',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByRole('heading', { name: 'Elige tus asientos' })).toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('always offers a way back to the search', async () => {
    vi.spyOn(seatsService, 'getSeatMap').mockResolvedValue(buildSeatMap());
    renderView();
    await screen.findByRole('heading', { name: 'Elige tus asientos' });
    await userEvent.click(screen.getByRole('link', { name: 'Volver a la búsqueda' }));
    expect(screen.getByText('Búsqueda')).toBeInTheDocument();
  });

  it('links from its header to the live occupancy dashboard of the flight', async () => {
    vi.spyOn(seatsService, 'getSeatMap').mockResolvedValue(buildSeatMap());
    renderView();
    const heading = await screen.findByRole('heading', { name: 'Elige tus asientos' });
    const header = heading.closest('header')!;
    expect(within(header).getByRole('link', { name: 'Ver ocupación en vivo' })).toHaveAttribute(
      'href',
      `/flights/${FLIGHT_ID}/dashboard`,
    );
  });

  it('shows the selection progress against the passengers in the URL', async () => {
    vi.spyOn(seatsService, 'getSeatMap').mockResolvedValue(buildSeatMap());
    renderView('?passengers=3');
    expect(await screen.findByTestId('selection-progress')).toHaveTextContent(
      'Asientos seleccionados: 0 de 3',
    );
  });

  it.each(['', '?passengers=0', '?passengers=7', '?passengers=2.5', '?passengers=abc'])(
    'falls back to 1 passenger for %j',
    async (search) => {
      vi.spyOn(seatsService, 'getSeatMap').mockResolvedValue(buildSeatMap());
      renderView(search);
      expect(await screen.findByTestId('selection-progress')).toHaveTextContent(
        'Asientos seleccionados: 0 de 1',
      );
    },
  );

  it('names the browser tab after the view and restores it on leave', async () => {
    document.title = 'SkySworn — Vuelos';
    vi.spyOn(seatsService, 'getSeatMap').mockResolvedValue(buildSeatMap());
    const { unmount } = renderView();
    await screen.findByRole('heading', { name: 'Elige tus asientos' });
    expect(document.title).toBe('SkySworn — Asientos');
    unmount();
    expect(document.title).toBe('SkySworn — Vuelos');
  });
});

describe('SeatMapView — locking seats', () => {
  const SESSION_ID = '0f8e3b1c-6a2d-4c55-9e7a-2b1f4d6c8a90';
  const EXPIRES_AT = '2099-12-13T10:05:00.000Z';
  let myHash: string;

  beforeAll(async () => {
    myHash = await hashSessionId(SESSION_ID);
  });

  beforeEach(() => sessionStorage.setItem(SESSION_ID_STORAGE_KEY, SESSION_ID));

  afterEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  function seat(seatNumber: string): SeatDTO {
    return buildSeatMap().seats.find((s) => s.seatNumber === seatNumber) as SeatDTO;
  }

  function mine(seatNumber: string): SeatDTO {
    return {
      ...seat(seatNumber),
      status: SeatStatus.LOCKED,
      lockedBy: myHash,
      lockExpiresAt: EXPIRES_AT,
    };
  }

  const MINE = (): Partial<SeatDTO> => ({
    status: SeatStatus.LOCKED,
    lockedBy: myHash,
    lockExpiresAt: EXPIRES_AT,
  });

  const seatButton = (seatNumber: string) =>
    screen.getByRole('button', { name: new RegExp(`^Asiento ${seatNumber},`) });

  const panel = () => screen.getByRole('region', { name: 'Tu selección' });

  async function openMap(search: string, overrides: Record<string, Partial<SeatDTO>> = {}) {
    vi.spyOn(seatsService, 'getSeatMap').mockResolvedValue(buildSeatMap(overrides));
    renderView(search);
    await screen.findByRole('heading', { name: 'Elige tus asientos' });
  }

  it('locks an available seat with this tab session and the passengers as the cap', async () => {
    await openMap('?passengers=2');
    let resolve!: (value: SeatDTO) => void;
    const lock = vi
      .spyOn(seatsService, 'lockSeat')
      .mockReturnValue(new Promise((r) => (resolve = r)));

    await userEvent.click(seatButton('1A'));

    expect(lock).toHaveBeenCalledWith(FLIGHT_ID, seat('1A').id, {
      sessionId: SESSION_ID,
      maxSeats: 2,
    });
    expect(seatButton('1A')).toBeDisabled();
    expect(seatButton('1A')).toHaveAttribute('aria-busy', 'true');

    await act(async () => resolve(mine('1A')));

    expect(seatButton('1A')).toHaveAccessibleName('Asiento 1A, Business, seleccionado por ti');
    expect(seatButton('1A')).toBeEnabled();
    expect(screen.getByTestId('selection-progress')).toHaveTextContent(
      'Asientos seleccionados: 1 de 2',
    );
  });

  it('a second click while the request is in flight sends nothing', async () => {
    await openMap('?passengers=2');
    const lock = vi.spyOn(seatsService, 'lockSeat').mockReturnValue(new Promise(() => undefined));

    await userEvent.click(seatButton('1A'));
    await userEvent.click(seatButton('1A'));

    expect(lock).toHaveBeenCalledTimes(1);
  });

  it('lists each seat with its class and price in COP, and the total', async () => {
    await openMap('?passengers=3', { '1A': MINE(), '10C': MINE() });

    const items = within(panel()).getAllByRole('listitem');
    // Each row ends with its × release control.
    expect(items.map((i) => normalize(i.textContent))).toEqual([
      '1A — Business$ 496.800×',
      '10C — Economy$ 276.000×',
    ]);
    expect(normalize(within(panel()).getByTestId('selection-total').textContent)).toBe(
      'Total$ 772.800',
    );
  });

  it('enables "Continuar al pago" only with N of N seats and opens the checkout with N (HU3 T1.1)', async () => {
    await openMap('?passengers=2', { '1A': MINE() });
    const continueButton = () => within(panel()).getByRole('button', { name: 'Continuar al pago' });
    expect(continueButton()).toBeDisabled();

    vi.spyOn(seatsService, 'lockSeat').mockResolvedValue(mine('2B'));
    await userEvent.click(seatButton('2B'));

    expect(screen.getByTestId('selection-progress')).toHaveTextContent('2 de 2');
    expect(continueButton()).toBeEnabled();
    const release = vi.spyOn(seatsService, 'releaseSeat');
    await userEvent.click(continueButton());
    expect(
      screen.getByText(`Checkout /flights/${FLIGHT_ID}/checkout?passengers=2`),
    ).toBeInTheDocument();
    expect(release).not.toHaveBeenCalled();
  });

  it('with N of N seats an available seat sends no request and says why', async () => {
    await openMap('?passengers=1', { '1A': MINE() });
    const lock = vi.spyOn(seatsService, 'lockSeat');

    await userEvent.click(seatButton('5D'));

    expect(lock).not.toHaveBeenCalled();
    expect(screen.getByTestId('toast-region')).toHaveTextContent('Ya elegiste todos tus asientos');
  });

  it('on a 409 collision shows the toast and refreshes the seat as locked by someone else', async () => {
    const getSeatMap = vi
      .spyOn(seatsService, 'getSeatMap')
      .mockResolvedValueOnce(buildSeatMap())
      .mockResolvedValueOnce(buildSeatMap({ '1A': LOCKED_BY_OTHER }));
    renderView('?passengers=2');
    await screen.findByRole('heading', { name: 'Elige tus asientos' });
    vi.spyOn(seatsService, 'lockSeat').mockRejectedValue(
      new ApiError(409, 'Este asiento acaba de ser seleccionado por otro pasajero'),
    );

    await userEvent.click(seatButton('1A'));

    expect(screen.getByTestId('toast-region')).toHaveTextContent(
      'Este asiento acaba de ser seleccionado por otro pasajero',
    );
    await waitFor(() =>
      expect(seatButton('1A')).toHaveAccessibleName(
        'Asiento 1A, Business, bloqueado por otro pasajero',
      ),
    );
    expect(seatButton('1A')).toBeDisabled();
    expect(getSeatMap).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('seat-map-skeleton')).not.toBeInTheDocument();
    expect(screen.getByTestId('selection-progress')).toHaveTextContent('0 de 2');
  });

  it('on any other 409 shows the server reason', async () => {
    await openMap('?passengers=2');
    vi.spyOn(seatsService, 'lockSeat').mockRejectedValue(
      new ApiError(409, 'El vuelo no admite selección de asientos'),
    );

    await userEvent.click(seatButton('1A'));

    expect(screen.getByTestId('toast-region')).toHaveTextContent(
      'El vuelo no admite selección de asientos',
    );
  });

  it('when the lock store is down the seat stays available and the error is shown', async () => {
    await openMap('?passengers=2');
    vi.spyOn(seatsService, 'lockSeat').mockRejectedValue(
      new ApiError(503, 'Servicio no disponible temporalmente, intenta de nuevo en un momento'),
    );

    await userEvent.click(seatButton('1A'));

    expect(screen.getByTestId('toast-region')).toHaveTextContent('Servicio no disponible');
    expect(seatButton('1A')).toHaveAccessibleName('Asiento 1A, Business, disponible');
    expect(seatButton('1A')).toBeEnabled();
  });

  it('after a reload (F5) the seats of this tab session still show as mine', async () => {
    await openMap('?passengers=2', { '3F': MINE(), '4A': LOCKED_BY_OTHER });

    await waitFor(() =>
      expect(seatButton('3F')).toHaveAccessibleName('Asiento 3F, Business, seleccionado por ti'),
    );
    expect(seatButton('4A')).toHaveAccessibleName(
      'Asiento 4A, Economy, bloqueado por otro pasajero',
    );
    expect(screen.getByTestId('selection-progress')).toHaveTextContent('1 de 2');
  });
});

describe('SeatMapView — releasing seats', () => {
  const SESSION_ID = '0f8e3b1c-6a2d-4c55-9e7a-2b1f4d6c8a90';
  const EXPIRES_AT = '2099-12-13T10:05:00.000Z';
  let myHash: string;

  beforeAll(async () => {
    myHash = await hashSessionId(SESSION_ID);
  });

  beforeEach(() => sessionStorage.setItem(SESSION_ID_STORAGE_KEY, SESSION_ID));

  afterEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  const MINE = (): Partial<SeatDTO> => ({
    status: SeatStatus.LOCKED,
    lockedBy: myHash,
    lockExpiresAt: EXPIRES_AT,
  });

  const seatId = (seatNumber: string) =>
    (buildSeatMap().seats.find((s) => s.seatNumber === seatNumber) as SeatDTO).id;

  const released = (seatNumber: string) => ({
    flightId: FLIGHT_ID,
    seatId: seatId(seatNumber),
    status: SeatStatus.AVAILABLE,
  });

  const seatButton = (seatNumber: string) =>
    screen.getByRole('button', { name: new RegExp(`^Asiento ${seatNumber},`) });
  const panel = () => screen.getByRole('region', { name: 'Tu selección' });
  const removeButton = (seatNumber: string) =>
    within(panel()).getByRole('button', { name: `Liberar asiento ${seatNumber}` });
  const releaseAllButton = () => within(panel()).getByRole('button', { name: 'Liberar todos' });
  const listed = () =>
    within(panel())
      .queryAllByRole('listitem')
      .map((i) => normalize(i.textContent).split(' — ')[0]);

  async function openMap(search: string, overrides: Record<string, Partial<SeatDTO>> = {}) {
    const getSeatMap = vi
      .spyOn(seatsService, 'getSeatMap')
      .mockResolvedValue(buildSeatMap(overrides));
    renderView(search);
    await screen.findByRole('heading', { name: 'Elige tus asientos' });
    await waitFor(() =>
      expect(within(panel()).queryAllByRole('listitem')).toHaveLength(
        Object.values(overrides).filter((o) => o.lockedBy === myHash).length,
      ),
    );
    return getSeatMap;
  }

  it('a click on an own seat releases it with this tab session', async () => {
    await openMap('?passengers=2', { '1A': MINE(), '10C': MINE() });
    let resolve!: (value: ReturnType<typeof released>) => void;
    const release = vi
      .spyOn(seatsService, 'releaseSeat')
      .mockReturnValue(new Promise((r) => (resolve = r)));
    const lock = vi.spyOn(seatsService, 'lockSeat');

    await userEvent.click(seatButton('1A'));

    expect(release).toHaveBeenCalledWith(FLIGHT_ID, seatId('1A'), SESSION_ID);
    expect(lock).not.toHaveBeenCalled();
    expect(seatButton('1A')).toBeDisabled();
    expect(seatButton('1A')).toHaveAttribute('aria-busy', 'true');
    expect(removeButton('1A')).toBeDisabled();

    await act(async () => resolve(released('1A')));

    expect(seatButton('1A')).toHaveAccessibleName('Asiento 1A, Business, disponible');
    expect(seatButton('1A')).toBeEnabled();
    expect(screen.getByTestId('selection-progress')).toHaveTextContent('1 de 2');
    expect(listed()).toEqual(['10C']);
    expect(normalize(within(panel()).getByTestId('selection-total').textContent)).toBe(
      'Total$ 276.000',
    );
  });

  it('a second click while the release is in flight sends nothing', async () => {
    await openMap('?passengers=2', { '1A': MINE() });
    const release = vi
      .spyOn(seatsService, 'releaseSeat')
      .mockReturnValue(new Promise(() => undefined));

    await userEvent.click(seatButton('1A'));
    await userEvent.click(seatButton('1A'));
    await userEvent.click(removeButton('1A'));

    expect(release).toHaveBeenCalledTimes(1);
  });

  it('the × of a listed seat releases only that seat', async () => {
    await openMap('?passengers=3', { '1A': MINE(), '10C': MINE() });
    const release = vi.spyOn(seatsService, 'releaseSeat').mockResolvedValue(released('10C'));

    await userEvent.click(removeButton('10C'));

    expect(release).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledWith(FLIGHT_ID, seatId('10C'), SESSION_ID);
    await waitFor(() => expect(listed()).toEqual(['1A']));
    expect(seatButton('10C')).toHaveAccessibleName('Asiento 10C, Economy, disponible');
    expect(screen.getByTestId('selection-progress')).toHaveTextContent('1 de 3');
  });

  it('a released seat frees the cap: an available seat can be locked again', async () => {
    await openMap('?passengers=1', { '1A': MINE() });
    vi.spyOn(seatsService, 'releaseSeat').mockResolvedValue(released('1A'));
    const lock = vi.spyOn(seatsService, 'lockSeat').mockReturnValue(new Promise(() => undefined));

    await userEvent.click(removeButton('1A'));
    await waitFor(() => expect(listed()).toEqual([]));
    await userEvent.click(seatButton('5D'));

    expect(lock).toHaveBeenCalledTimes(1);
  });

  it('"Liberar todos" releases every own seat in parallel and is disabled meanwhile', async () => {
    await openMap('?passengers=3', { '1A': MINE(), '2B': MINE(), '10C': MINE() });
    const resolvers = new Map<string, () => void>();
    const release = vi
      .spyOn(seatsService, 'releaseSeat')
      .mockImplementation(
        (_flightId, id) =>
          new Promise((r) =>
            resolvers.set(id, () => r({ flightId: FLIGHT_ID, seatId: id, status: 'AVAILABLE' })),
          ),
      );

    await userEvent.click(releaseAllButton());

    expect(release).toHaveBeenCalledTimes(3);
    expect(new Set(release.mock.calls.map((c) => c[1]))).toEqual(
      new Set([seatId('1A'), seatId('2B'), seatId('10C')]),
    );
    expect(releaseAllButton()).toBeDisabled();
    expect(removeButton('2B')).toBeDisabled();
    expect(seatButton('2B')).toBeDisabled();

    await act(async () => resolvers.forEach((resolve) => resolve()));

    expect(screen.getByTestId('selection-progress')).toHaveTextContent('0 de 3');
    expect(listed()).toEqual([]);
    expect(
      within(panel()).queryByRole('button', { name: 'Liberar todos' }),
    ).not.toBeInTheDocument();
  });

  it('"Liberar todos" with a partial failure keeps the failed seat as mine and says so (Q5)', async () => {
    await openMap('?passengers=3', { '1A': MINE(), '2B': MINE(), '10C': MINE() });
    vi.spyOn(seatsService, 'releaseSeat').mockImplementation(async (_flightId, id) => {
      if (id === seatId('2B')) {
        throw new ApiError(
          503,
          'Servicio no disponible temporalmente, intenta de nuevo en un momento',
        );
      }
      return { flightId: FLIGHT_ID, seatId: id, status: 'AVAILABLE' };
    });

    await userEvent.click(releaseAllButton());

    await waitFor(() => expect(listed()).toEqual(['2B']));
    expect(seatButton('2B')).toHaveAccessibleName('Asiento 2B, Business, seleccionado por ti');
    expect(seatButton('2B')).toBeEnabled();
    expect(seatButton('1A')).toHaveAccessibleName('Asiento 1A, Business, disponible');
    expect(screen.getByTestId('toast-region')).toHaveTextContent(
      'No pudimos liberar el asiento 2B',
    );
    expect(releaseAllButton()).toBeEnabled();
  });

  it('names every seat that failed when several do', async () => {
    await openMap('?passengers=3', { '1A': MINE(), '2B': MINE(), '10C': MINE() });
    vi.spyOn(seatsService, 'releaseSeat').mockImplementation(async (_flightId, id) => {
      if (id === seatId('10C')) return { flightId: FLIGHT_ID, seatId: id, status: 'AVAILABLE' };
      throw new ApiError(0, 'No se pudo conectar con el servidor');
    });

    await userEvent.click(releaseAllButton());

    expect(await screen.findByText('No pudimos liberar los asientos 1A y 2B')).toBeInTheDocument();
    expect(listed()).toEqual(['1A', '2B']);
  });

  it('when the lock store is down a single release keeps the seat and shows the error', async () => {
    await openMap('?passengers=2', { '1A': MINE() });
    vi.spyOn(seatsService, 'releaseSeat').mockRejectedValue(
      new ApiError(503, 'Servicio no disponible temporalmente, intenta de nuevo en un momento'),
    );

    await userEvent.click(seatButton('1A'));

    expect(await screen.findByText(/Servicio no disponible/)).toBeInTheDocument();
    expect(seatButton('1A')).toHaveAccessibleName('Asiento 1A, Business, seleccionado por ti');
    expect(seatButton('1A')).toBeEnabled();
  });

  it.each([
    [404, 'Este asiento ya no está seleccionado', {}, 'disponible'],
    [
      403,
      'Este asiento está seleccionado por otro pasajero',
      LOCKED_BY_OTHER,
      'bloqueado por otro pasajero',
    ],
  ])(
    'on a %i the seat is no longer mine: shows the reason and refreshes the map without skeleton',
    async (status, message, refreshed, appearance) => {
      const getSeatMap = vi
        .spyOn(seatsService, 'getSeatMap')
        .mockResolvedValueOnce(buildSeatMap({ '1A': MINE() }))
        .mockResolvedValueOnce(buildSeatMap({ '1A': refreshed }));
      renderView('?passengers=2');
      await waitFor(() => expect(seatButton('1A')).toHaveAccessibleName(/seleccionado por ti$/));
      vi.spyOn(seatsService, 'releaseSeat').mockRejectedValue(new ApiError(status, message));

      await userEvent.click(seatButton('1A'));

      expect(screen.getByTestId('toast-region')).toHaveTextContent(message);
      await waitFor(() =>
        expect(seatButton('1A')).toHaveAccessibleName(`Asiento 1A, Business, ${appearance}`),
      );
      expect(getSeatMap).toHaveBeenCalledTimes(2);
      expect(screen.queryByTestId('seat-map-skeleton')).not.toBeInTheDocument();
      expect(screen.getByTestId('selection-progress')).toHaveTextContent('0 de 2');
    },
  );

  it('if refreshing the stale map fails, the current map stays on screen', async () => {
    vi.spyOn(seatsService, 'getSeatMap')
      .mockResolvedValueOnce(buildSeatMap({ '1A': MINE() }))
      .mockRejectedValueOnce(new ApiError(0, 'No se pudo conectar con el servidor'));
    renderView('?passengers=2');
    await waitFor(() => expect(seatButton('1A')).toHaveAccessibleName(/seleccionado por ti$/));
    vi.spyOn(seatsService, 'releaseSeat').mockRejectedValue(
      new ApiError(404, 'Este asiento ya no está seleccionado'),
    );

    await userEvent.click(seatButton('1A'));

    expect(screen.getByTestId('toast-region')).toHaveTextContent(
      'Este asiento ya no está seleccionado',
    );
    await waitFor(() => expect(seatButton('1A')).toBeEnabled());
    expect(screen.getByRole('heading', { name: 'Elige tus asientos' })).toBeInTheDocument();
  });

  it('offers no "Liberar todos" without own seats', async () => {
    await openMap('?passengers=2', { '4A': LOCKED_BY_OTHER });
    expect(
      within(panel()).queryByRole('button', { name: 'Liberar todos' }),
    ).not.toBeInTheDocument();
  });

  it('"Continuar al pago" waits while a release is in flight', async () => {
    await openMap('?passengers=1', { '1A': MINE() });
    vi.spyOn(seatsService, 'releaseSeat').mockReturnValue(new Promise(() => undefined));
    const continueButton = within(panel()).getByRole('button', { name: 'Continuar al pago' });
    expect(continueButton).toBeEnabled();

    await userEvent.click(removeButton('1A'));

    expect(continueButton).toBeDisabled();
  });
});

describe('SeatMapView — realtime', () => {
  const SESSION_ID = '5d2c7a10-3b4e-4f61-8a9b-0c1d2e3f4a5b';
  const OTHER_HASH = 'b'.repeat(64);
  const EXPIRES_AT = '2099-12-13T10:05:00.000Z';
  let myHash: string;

  beforeAll(async () => {
    myHash = await hashSessionId(SESSION_ID);
  });

  beforeEach(() => sessionStorage.setItem(SESSION_ID_STORAGE_KEY, SESSION_ID));

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  const MINE = (): Partial<SeatDTO> => ({
    status: SeatStatus.LOCKED,
    lockedBy: myHash,
    lockExpiresAt: EXPIRES_AT,
  });

  const seatId = (seatNumber: string) =>
    (buildSeatMap().seats.find((s) => s.seatNumber === seatNumber) as SeatDTO).id;
  const seatButton = (seatNumber: string) =>
    screen.getByRole('button', { name: new RegExp(`^Asiento ${seatNumber},`) });
  const panel = () => screen.getByRole('region', { name: 'Tu selección' });

  async function openMap(
    search = '?passengers=2',
    overrides: Record<string, Partial<SeatDTO>> = {},
    flight: Parameters<typeof buildSeatMap>[1] = {},
  ) {
    const getSeatMap = vi
      .spyOn(seatsService, 'getSeatMap')
      .mockResolvedValue(buildSeatMap(overrides, flight));
    renderView(search);
    await screen.findByRole('heading', { name: 'Elige tus asientos' });
    await waitFor(() =>
      expect(within(panel()).queryAllByRole('listitem')).toHaveLength(
        Object.values(overrides).filter((o) => o.lockedBy === myHash).length,
      ),
    );
    const socket = lastSocket();
    act(() => socket.serverSend('connect'));
    return { getSeatMap, socket };
  }

  const sendLocked = (seatNumber: string, lockedBy: string, flightId = FLIGHT_ID) =>
    act(() =>
      lastSocket().serverSend(SEAT_LOCKED, {
        flightId,
        seatId: seatId(seatNumber),
        lockedBy,
        lockExpiresAt: EXPIRES_AT,
      }),
    );
  const sendReleased = (
    seatNumber: string,
    reason: SeatReleaseReason = SeatReleaseReason.MANUAL,
    flightId = FLIGHT_ID,
  ) =>
    act(() =>
      lastSocket().serverSend(SEAT_RELEASED, { flightId, seatId: seatId(seatNumber), reason }),
    );
  const sendBooked = (seatNumbers: string[], flightId = FLIGHT_ID) =>
    act(() => lastSocket().serverSend(SEAT_BOOKED, { flightId, seatIds: seatNumbers.map(seatId) }));
  const sendStatus = (status: FlightStatus, flightId = FLIGHT_ID) =>
    act(() =>
      lastSocket().serverSend(FLIGHT_STATUS_CHANGED, {
        flightId,
        status,
        updatedAt: '2026-12-13T10:00:00.000Z',
      }),
    );

  it('joins the room of this flight once connected', async () => {
    const { socket } = await openMap();
    expect(socket.emitted.filter(([event]) => event === FLIGHT_JOIN)).toEqual([
      [FLIGHT_JOIN, { flightId: FLIGHT_ID }],
    ]);
  });

  it('a seat locked by another passenger turns locked at once, with a transition', async () => {
    await openMap();

    sendLocked('5C', OTHER_HASH);

    const seat = seatButton('5C');
    expect(seat).toHaveAccessibleName('Asiento 5C, Economy, bloqueado por otro pasajero');
    expect(seat).toBeDisabled();
    expect(seat).toHaveAttribute('data-highlighted', 'true');
    expect(seatButton('5D')).not.toHaveAttribute('data-highlighted');
  });

  it('a seat released by another passenger turns available at once, with a transition', async () => {
    await openMap('?passengers=2', { '7B': LOCKED_BY_OTHER });

    sendReleased('7B');

    const seat = seatButton('7B');
    expect(seat).toHaveAccessibleName('Asiento 7B, Economy, disponible');
    expect(seat).toBeEnabled();
    expect(seat).toHaveAttribute('data-highlighted', 'true');
  });

  it('the transition fades after about 2 seconds', async () => {
    await openMap();
    vi.useFakeTimers();

    sendLocked('5C', OTHER_HASH);
    expect(seatButton('5C')).toHaveAttribute('data-highlighted', 'true');

    act(() => vi.advanceTimersByTime(1900));
    expect(seatButton('5C')).toHaveAttribute('data-highlighted', 'true');
    act(() => vi.advanceTimersByTime(200));
    expect(seatButton('5C')).not.toHaveAttribute('data-highlighted');
  });

  it('the echo of an own lock or release changes nothing and has no transition', async () => {
    await openMap('?passengers=2', { '1A': MINE() });

    sendLocked('1A', myHash);
    expect(seatButton('1A')).toHaveAccessibleName('Asiento 1A, Business, seleccionado por ti');
    expect(seatButton('1A')).not.toHaveAttribute('data-highlighted');

    sendReleased('2B');
    expect(seatButton('2B')).toHaveAccessibleName('Asiento 2B, Business, disponible');
    expect(seatButton('2B')).not.toHaveAttribute('data-highlighted');
  });

  it('applying the same event twice is idempotent', async () => {
    await openMap();

    sendLocked('5C', OTHER_HASH);
    sendLocked('5C', OTHER_HASH);
    sendReleased('5C');
    sendReleased('5C');

    expect(seatButton('5C')).toHaveAccessibleName('Asiento 5C, Economy, disponible');
  });

  it('an own seat released by the server leaves the selection', async () => {
    await openMap('?passengers=2', { '1A': MINE(), '10C': MINE() });

    sendReleased('1A', SeatReleaseReason.EXPIRED);

    expect(screen.getByTestId('selection-progress')).toHaveTextContent(
      'Asientos seleccionados: 1 de 2',
    );
    expect(seatButton('1A')).toHaveAccessibleName('Asiento 1A, Business, disponible');
  });

  it('never changes a BOOKED seat', async () => {
    await openMap('?passengers=2', { '4A': BOOKED });

    sendLocked('4A', OTHER_HASH);
    sendReleased('4A');

    expect(seatButton('4A')).toHaveAccessibleName('Asiento 4A, Economy, ocupado');
  });

  describe('seat.booked (HU3 S4)', () => {
    it('the purchased seats turn BOOKED at once, disabled for good, with a transition', async () => {
      await openMap('?passengers=2', { '7B': LOCKED_BY_OTHER });

      sendBooked(['5C', '7B']);

      for (const seatNumber of ['5C', '7B']) {
        const seat = seatButton(seatNumber);
        expect(seat).toHaveAccessibleName(`Asiento ${seatNumber}, Economy, ocupado`);
        expect(seat).toBeDisabled();
        expect(seat).toHaveAttribute('data-highlighted', 'true');
      }
      expect(seatButton('5D')).not.toHaveAttribute('data-highlighted');
    });

    it('is idempotent, and no later lock event revives a BOOKED seat (A6)', async () => {
      await openMap('?passengers=2', { '7B': LOCKED_BY_OTHER });

      sendBooked(['7B']);
      sendBooked(['7B']);
      sendReleased('7B', SeatReleaseReason.EXPIRED);
      sendLocked('7B', OTHER_HASH);

      expect(seatButton('7B')).toHaveAccessibleName('Asiento 7B, Economy, ocupado');
      expect(seatButton('7B')).toBeDisabled();
    });

    it('own seats bought elsewhere leave the selection without an expiry message', async () => {
      await openMap('?passengers=2', { '1A': MINE(), '10C': MINE() });

      sendBooked(['1A']);

      expect(screen.getByTestId('selection-progress')).toHaveTextContent(
        'Asientos seleccionados: 1 de 2',
      );
      expect(seatButton('1A')).toHaveAccessibleName('Asiento 1A, Business, ocupado');
      expect(screen.queryByText(/Se venció/)).not.toBeInTheDocument();
    });

    it('ignores seat.booked of another flight', async () => {
      await openMap();

      sendBooked(['5C'], '33333333-3333-4333-8333-333333333333');

      expect(seatButton('5C')).toHaveAccessibleName('Asiento 5C, Economy, disponible');
    });

    it('a flight sold out live shows the "Agotado" badge (T4.7)', async () => {
      await openMap();

      sendStatus(FlightStatus.SOLD_OUT);

      expect(within(screen.getByTestId('flight-summary')).getByText('Agotado')).toBeInTheDocument();
    });
  });

  it('ignores events of another flight', async () => {
    await openMap('?passengers=2', { '7B': LOCKED_BY_OTHER });
    const elsewhere = '33333333-3333-4333-8333-333333333333';

    sendLocked('5C', OTHER_HASH, elsewhere);
    sendReleased('7B', SeatReleaseReason.MANUAL, elsewhere);
    sendStatus(FlightStatus.CANCELLED, elsewhere);

    expect(seatButton('5C')).toHaveAccessibleName('Asiento 5C, Economy, disponible');
    expect(seatButton('7B')).toHaveAccessibleName(
      'Asiento 7B, Economy, bloqueado por otro pasajero',
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('after a reconnect, joins again and refreshes the map without the skeleton', async () => {
    const { getSeatMap, socket } = await openMap();
    let resolve!: (value: ReturnType<typeof buildSeatMap>) => void;
    getSeatMap.mockReturnValueOnce(new Promise((r) => (resolve = r)));

    act(() => {
      socket.serverSend('disconnect', 'transport close');
      socket.serverSend('connect');
    });

    expect(getSeatMap).toHaveBeenCalledTimes(2);
    expect(socket.emitted.filter(([event]) => event === FLIGHT_JOIN)).toHaveLength(2);
    expect(screen.queryByTestId('seat-map-skeleton')).not.toBeInTheDocument();

    await act(async () => resolve(buildSeatMap({ '5C': LOCKED_BY_OTHER })));

    expect(seatButton('5C')).toHaveAccessibleName(
      'Asiento 5C, Economy, bloqueado por otro pasajero',
    );
  });

  it('a failed refresh after a reconnect keeps the current map', async () => {
    const { getSeatMap, socket } = await openMap();
    getSeatMap.mockRejectedValueOnce(new ApiError(0, 'No se pudo conectar con el servidor'));

    act(() => {
      socket.serverSend('disconnect', 'transport close');
      socket.serverSend('connect');
    });
    await act(async () => undefined);

    expect(screen.getByRole('heading', { name: 'Elige tus asientos' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('a delay updates the flight status badge and keeps the map usable', async () => {
    await openMap();

    sendStatus(FlightStatus.DELAYED);

    expect(within(screen.getByTestId('flight-summary')).getByText('Retrasado')).toBeInTheDocument();
    expect(seatButton('5C')).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  describe('cancelled flight', () => {
    async function expectLockedDown() {
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('Este vuelo fue cancelado');
      expect(
        within(screen.getByTestId('flight-summary')).getByText('Cancelado'),
      ).toBeInTheDocument();
      expect(seatButton('5C')).toBeDisabled();
      expect(seatButton('1A')).toBeDisabled();
      expect(within(panel()).getByRole('button', { name: 'Liberar asiento 1A' })).toBeDisabled();
      expect(within(panel()).getByRole('button', { name: 'Liberar todos' })).toBeDisabled();
      expect(within(panel()).getByRole('button', { name: 'Continuar al pago' })).toBeDisabled();
      return alert;
    }

    it('a live cancellation blocks every interaction and offers the way back', async () => {
      await openMap('?passengers=1', { '1A': MINE() });
      const lock = vi.spyOn(seatsService, 'lockSeat');
      const release = vi.spyOn(seatsService, 'releaseSeat');

      sendStatus(FlightStatus.CANCELLED);

      const alert = await expectLockedDown();
      await userEvent.click(seatButton('5C'));
      expect(lock).not.toHaveBeenCalled();
      expect(release).not.toHaveBeenCalled();

      await userEvent.click(within(alert).getByRole('link', { name: 'Volver a la búsqueda' }));
      expect(screen.getByText('Búsqueda')).toBeInTheDocument();
    });

    it('a map that loads already cancelled is blocked the same way', async () => {
      await openMap('?passengers=1', { '1A': MINE() }, { status: FlightStatus.CANCELLED });

      await expectLockedDown();
    });
  });

  describe('sold-out flight (HU3 S5)', () => {
    const SOLD_OUT_MESSAGE = 'Este vuelo está agotado. Ya no quedan asientos disponibles.';

    it('a flight sold out live says so and offers the way back to the search', async () => {
      await openMap();

      sendStatus(FlightStatus.SOLD_OUT);

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(SOLD_OUT_MESSAGE);
      await userEvent.click(within(alert).getByRole('link', { name: 'Volver a la búsqueda' }));
      expect(screen.getByText('Búsqueda')).toBeInTheDocument();
    });

    it('a map that loads already sold out shows the same notice', async () => {
      await openMap('?passengers=1', {}, { status: FlightStatus.SOLD_OUT });

      expect(await screen.findByRole('alert')).toHaveTextContent(SOLD_OUT_MESSAGE);
    });
  });
});

describe('SeatMapView — lock expiry and countdown (S6)', () => {
  const SESSION_ID = '7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
  const OTHER_HASH = 'c'.repeat(64);
  const T0 = Date.parse('2026-12-13T12:00:00.000Z');
  let myHash: string;

  beforeAll(async () => {
    myHash = await hashSessionId(SESSION_ID);
  });

  beforeEach(() => {
    sessionStorage.setItem(SESSION_ID_STORAGE_KEY, SESSION_ID);
    // Keeps RTL's polling alive while the clock is under test control.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(T0);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    sessionStorage.clear();
    resetServerClock();
  });

  /** A lock that expires `ms` after T0 on the server clock. */
  const lockedFor = (lockedBy: string, ms: number): Partial<SeatDTO> => ({
    status: SeatStatus.LOCKED,
    lockedBy,
    lockExpiresAt: new Date(T0 + ms).toISOString(),
  });
  const mineFor = (ms: number) => lockedFor(myHash, ms);

  const seatId = (seatNumber: string) =>
    (buildSeatMap().seats.find((s) => s.seatNumber === seatNumber) as SeatDTO).id;
  const seatButton = (seatNumber: string) =>
    screen.getByRole('button', { name: new RegExp(`^Asiento ${seatNumber},`) });
  const panel = () => screen.getByRole('region', { name: 'Tu selección' });
  const tick = (ms: number) => act(() => vi.advanceTimersByTime(ms));

  /** `ownSeats`: how many own seats the panel lists once loaded (expired ones never show). */
  async function openMap(
    search: string,
    overrides: Record<string, Partial<SeatDTO>>,
    ownSeats = Object.values(overrides).filter((o) => o.lockedBy === myHash).length,
  ) {
    vi.spyOn(seatsService, 'getSeatMap').mockResolvedValue(buildSeatMap(overrides));
    renderView(search);
    await screen.findByRole('heading', { name: 'Elige tus asientos' });
    await waitFor(() => expect(within(panel()).queryAllByRole('listitem')).toHaveLength(ownSeats));
    act(() => lastSocket().serverSend('connect'));
  }

  const sendReleased = (seatNumber: string) =>
    act(() =>
      lastSocket().serverSend(SEAT_RELEASED, {
        flightId: FLIGHT_ID,
        seatId: seatId(seatNumber),
        reason: SeatReleaseReason.EXPIRED,
      }),
    );

  it('the panel counts down to the nearest expiry among own seats', async () => {
    await openMap('?passengers=3', {
      '10C': mineFor(240_500),
      '1A': mineFor(120_500),
      '5D': lockedFor(OTHER_HASH, 30_500),
    });

    expect(within(panel()).getByRole('timer')).toHaveTextContent('02:00');
  });

  it('shows no countdown without own seats', async () => {
    await openMap('?passengers=2', { '5D': lockedFor(OTHER_HASH, 30_500) });

    expect(within(panel()).queryByRole('timer')).not.toBeInTheDocument();
  });

  it('the countdown turns red in the last minute', async () => {
    await openMap('?passengers=1', { '1A': mineFor(61_000) });
    expect(within(panel()).getByRole('timer')).not.toHaveClass('text-sw-red');

    tick(2000);

    expect(within(panel()).getByRole('timer')).toHaveClass('text-sw-red');
  });

  it('at 00:00 an own seat leaves the selection, turns available and says so; the server event changes nothing more', async () => {
    await openMap('?passengers=2', { '1A': mineFor(5000), '10C': mineFor(240_000) });
    expect(seatButton('1A')).toHaveAccessibleName('Asiento 1A, Business, seleccionado por ti');

    tick(5100);

    expect(seatButton('1A')).toHaveAccessibleName('Asiento 1A, Business, disponible');
    expect(seatButton('1A')).not.toHaveAttribute('data-highlighted');
    expect(screen.getByTestId('selection-progress')).toHaveTextContent(
      'Asientos seleccionados: 1 de 2',
    );
    expect(within(panel()).getByRole('timer')).toHaveTextContent('03:54');
    expect(screen.getByTestId('toast-region')).toHaveTextContent(
      'Se venció el tiempo de reserva del asiento 1A',
    );

    sendReleased('1A');

    expect(seatButton('1A')).toHaveAccessibleName('Asiento 1A, Business, disponible');
    expect(seatButton('1A')).not.toHaveAttribute('data-highlighted');
  });

  it('an own seat released as EXPIRED by the server before the local 00:00 still says so, once', async () => {
    await openMap('?passengers=2', { '1A': mineFor(5000), '10C': mineFor(240_000) });

    tick(4000);
    sendReleased('1A');

    expect(seatButton('1A')).toHaveAccessibleName('Asiento 1A, Business, disponible');
    expect(seatButton('1A')).not.toHaveAttribute('data-highlighted');
    expect(screen.getByTestId('toast-region')).toHaveTextContent(
      'Se venció el tiempo de reserva del asiento 1A',
    );

    tick(1100);

    expect(screen.getAllByText('Se venció el tiempo de reserva del asiento 1A')).toHaveLength(1);
  });

  it('own seats that expire together get one message naming them all', async () => {
    await openMap('?passengers=2', { '1A': mineFor(3000), '1B': mineFor(3000) });

    tick(3100);

    expect(screen.getByTestId('toast-region')).toHaveTextContent(
      'Se venció el tiempo de reserva de los asientos 1A y 1B',
    );
    expect(within(panel()).queryByRole('timer')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continuar al pago' })).toBeDisabled();
  });

  it('a seat whose lock by another passenger expired turns available on time, with the transition', async () => {
    await openMap('?passengers=1', { '5D': lockedFor(OTHER_HASH, 4000) });

    tick(3900);
    expect(seatButton('5D')).toHaveAccessibleName(/bloqueado/);
    tick(200);

    expect(seatButton('5D')).toHaveAccessibleName('Asiento 5D, Economy, disponible');
    expect(seatButton('5D')).toBeEnabled();
    expect(seatButton('5D')).toHaveAttribute('data-highlighted', 'true');
    expect(screen.getByTestId('toast-region')).toBeEmptyDOMElement();
  });

  it('a lock that already expired when the map loads shows as available', async () => {
    await openMap('?passengers=1', { '5D': lockedFor(OTHER_HASH, -1000), '1A': mineFor(-1000) }, 0);

    expect(seatButton('5D')).toHaveAccessibleName('Asiento 5D, Economy, disponible');
    expect(seatButton('1A')).toHaveAccessibleName('Asiento 1A, Business, disponible');
    expect(within(panel()).queryByRole('timer')).not.toBeInTheDocument();
  });

  it('expires on the server clock, not on a local clock 2 minutes behind', async () => {
    const serverT0 = T0 + 120_000;
    recordServerDate(new Date(serverT0).toUTCString(), T0, T0);
    await openMap('?passengers=1', {
      '1A': { ...mineFor(0), lockExpiresAt: new Date(serverT0 + 90_500).toISOString() },
    });

    expect(within(panel()).getByRole('timer').textContent).toMatch(/^01:(29|30)$/);
    tick(88_000);
    expect(seatButton('1A')).toHaveAccessibleName('Asiento 1A, Business, seleccionado por ti');

    tick(3500);
    expect(seatButton('1A')).toHaveAccessibleName('Asiento 1A, Business, disponible');
  });
});

describe('SeatMapView — polish and accessibility (S7)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('renders the seat brand icon next to the seat map heading', async () => {
    vi.spyOn(seatsService, 'getSeatMap').mockResolvedValue(buildSeatMap());
    renderView('?passengers=2');

    const heading = await screen.findByRole('heading', { name: 'Elige tus asientos' });
    const header = heading.closest('header')!;
    expect(within(header).getByTestId('icon-seat')).toBeInTheDocument();
  });

  it('keeps the summary panel sticky on narrow screens with a bounded seat list and keyboard scroll margin', async () => {
    const map = buildSeatMap();
    const first = map.seats.find((s) => s.seatNumber === '1A')!;
    const sessionId = '11111111-1111-4111-8111-111111111111';
    sessionStorage.setItem(SESSION_ID_STORAGE_KEY, sessionId);
    const hash = await hashSessionId(sessionId);
    vi.spyOn(seatsService, 'getSeatMap').mockResolvedValue(
      buildSeatMap({
        [first.seatNumber]: {
          status: SeatStatus.LOCKED,
          lockedBy: hash,
          lockExpiresAt: '2099-01-01T00:00:00.000Z',
        },
      }),
    );

    renderView('?passengers=2');
    const panel = await screen.findByRole('region', { name: 'Tu selección' });
    expect(panel.parentElement).toHaveClass('sticky', 'bottom-0', 'z-30');
    expect(await within(panel).findByRole('list')).toHaveClass('max-h-28', 'overflow-y-auto');
    expect(screen.getByRole('button', { name: 'Asiento 1B, Business, disponible' })).toHaveClass(
      'scroll-mb-64',
    );
  });

  it('locks and releases a seat via keyboard (Enter and Space) and updates aria-pressed', async () => {
    const sessionId = '22222222-2222-4222-8222-222222222222';
    sessionStorage.setItem(SESSION_ID_STORAGE_KEY, sessionId);
    const hash = await hashSessionId(sessionId);
    const map = buildSeatMap();
    const seat1A = map.seats.find((s) => s.seatNumber === '1A')!;
    vi.spyOn(seatsService, 'getSeatMap').mockResolvedValue(map);
    const lockSpy = vi.spyOn(seatsService, 'lockSeat').mockResolvedValue({
      ...seat1A,
      status: SeatStatus.LOCKED,
      lockedBy: hash,
      lockExpiresAt: '2099-01-01T00:00:00.000Z',
    });
    const releaseSpy = vi.spyOn(seatsService, 'releaseSeat').mockResolvedValue({
      flightId: FLIGHT_ID,
      seatId: seat1A.id,
      status: SeatStatus.AVAILABLE,
    });

    const user = userEvent.setup();
    renderView('?passengers=2');
    const button = await screen.findByRole('button', { name: 'Asiento 1A, Business, disponible' });
    expect(button).toHaveAttribute('aria-pressed', 'false');

    button.focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(lockSpy).toHaveBeenCalledTimes(1));
    const mine = screen.getByRole('button', { name: 'Asiento 1A, Business, seleccionado por ti' });
    expect(mine).toHaveAttribute('aria-pressed', 'true');

    mine.focus();
    await user.keyboard(' ');
    await waitFor(() => expect(releaseSpy).toHaveBeenCalledTimes(1));
    expect(
      screen.getByRole('button', { name: 'Asiento 1A, Business, disponible' }),
    ).toHaveAttribute('aria-pressed', 'false');
  });
});
