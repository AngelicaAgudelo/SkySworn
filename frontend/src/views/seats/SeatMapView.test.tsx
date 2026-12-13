import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ApiError } from '../../services/api.client';
import * as seatsService from '../../services/seats.service';
import { BOOKED, buildSeatMap, FLIGHT_ID } from '../../test/seatMap';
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
