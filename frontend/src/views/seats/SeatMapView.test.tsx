import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { hashSessionId, SeatStatus, type SeatDTO } from '@skysworn/shared';
import { SESSION_ID_STORAGE_KEY } from '../../hooks/useSessionId';
import { ApiError } from '../../services/api.client';
import * as seatsService from '../../services/seats.service';
import { BOOKED, buildSeatMap, FLIGHT_ID, LOCKED_BY_OTHER } from '../../test/seatMap';
import { SeatMapView } from './SeatMapView';

function renderView(search = '') {
  return render(
    <MemoryRouter initialEntries={[`/flights/${FLIGHT_ID}/seats${search}`]}>
      <Routes>
        <Route path="/" element={<p>Búsqueda</p>} />
        <Route path="/flights/:flightId/seats" element={<SeatMapView />} />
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
  const EXPIRES_AT = '2026-12-13T10:05:00.000Z';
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
    expect(items.map((i) => normalize(i.textContent))).toEqual([
      '1A — Business$ 496.800',
      '10C — Economy$ 276.000',
    ]);
    expect(normalize(within(panel()).getByTestId('selection-total').textContent)).toBe(
      'Total$ 772.800',
    );
  });

  it('enables "Continuar al pago" only with N of N seats and keeps the locks (Q8)', async () => {
    await openMap('?passengers=2', { '1A': MINE() });
    const continueButton = () => within(panel()).getByRole('button', { name: 'Continuar al pago' });
    expect(continueButton()).toBeDisabled();

    vi.spyOn(seatsService, 'lockSeat').mockResolvedValue(mine('2B'));
    await userEvent.click(seatButton('2B'));

    expect(screen.getByTestId('selection-progress')).toHaveTextContent('2 de 2');
    expect(continueButton()).toBeEnabled();
    await userEvent.click(continueButton());
    expect(screen.getByTestId('toast-region')).toHaveTextContent('Pago disponible próximamente');
    expect(seatButton('1A')).toHaveAccessibleName(/seleccionado por ti$/);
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
