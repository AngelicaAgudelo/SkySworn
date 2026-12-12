import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FlightDTO } from '@skysworn/shared';
import { FlightsView } from './FlightsView';
import * as flightsService from '../../services/flights.service';
import { ApiError } from '../../services/api.client';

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

const DATE = '2099-12-20';

async function fillAndSearch() {
  const user = userEvent.setup();
  await user.selectOptions(screen.getByLabelText('Origen'), 'BOG');
  await user.selectOptions(screen.getByLabelText('Destino'), 'MDE');
  fireEvent.change(screen.getByLabelText('Fecha de ida'), { target: { value: DATE } });
  await user.click(screen.getByRole('button', { name: 'Buscar vuelos' }));
}

describe('FlightsView', () => {
  afterEach(() => vi.restoreAllMocks());

  it('antes de buscar invita a hacer una búsqueda', () => {
    render(<FlightsView />);
    expect(screen.getByText(/Elige origen, destino y fecha/)).toBeInTheDocument();
  });

  it('busca y muestra las tarjetas en el orden recibido, con el encabezado de la ruta', async () => {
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

  it('muestra un mensaje cuando no hay vuelos', async () => {
    vi.spyOn(flightsService, 'searchFlights').mockResolvedValue({ outbound: [], inbound: [] });
    render(<FlightsView />);
    await fillAndSearch();
    expect(await screen.findByText(/No encontramos vuelos/)).toBeInTheDocument();
  });

  it('muestra el estado de carga mientras espera', async () => {
    vi.spyOn(flightsService, 'searchFlights').mockReturnValue(new Promise(() => undefined));
    render(<FlightsView />);
    await fillAndSearch();
    expect(screen.getByRole('status')).toHaveTextContent('Buscando vuelos');
  });

  it('muestra el error de la API con el detalle por campo', async () => {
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
});
