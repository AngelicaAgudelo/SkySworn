import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { BookingStatus, CardBrand, SeatClass, type BookingConfirmationDTO } from '@skysworn/shared';
import { SESSION_ID_STORAGE_KEY } from '../../hooks/useSessionId';
import { ApiError } from '../../services/api.client';
import * as bookingsService from '../../services/bookings.service';
import { BookingConfirmationView } from './BookingConfirmationView';

const SESSION_ID = '0f8e3b1c-6a2d-4c55-9e7a-2b1f4d6c8a90';

const BOOKING: BookingConfirmationDTO = {
  id: '99999999-9999-4999-8999-999999999999',
  pnrCode: 'ABC234',
  status: BookingStatus.CONFIRMED,
  flight: {
    flightId: '11111111-1111-4111-8111-111111111111',
    flightNumber: 'SK013-1215',
    origin: 'BOG',
    destination: 'MDE',
    // 19:45 and 20:40 in Bogotá.
    departureTime: '2099-12-14T00:45:00.000Z',
    arrivalTime: '2099-12-14T01:40:00.000Z',
  },
  items: [
    {
      seatId: '22222222-2222-4222-8222-000000000000',
      seatNumber: '1A',
      seatClass: SeatClass.BUSINESS,
      passengerFullName: 'Ana Pérez',
      seatPriceCop: 496_800,
      extraBaggageCount: 1,
      baggageFeeCop: 120_000,
    },
    {
      seatId: '22222222-2222-4222-8222-000000000056',
      seatNumber: '10C',
      seatClass: SeatClass.ECONOMY,
      passengerFullName: 'Luis Gómez',
      seatPriceCop: 276_000,
      extraBaggageCount: 0,
      baggageFeeCop: 0,
    },
  ],
  seatsSubtotalCop: 772_800,
  baggageTotalCop: 120_000,
  totalAmountCop: 892_800,
  cardBrand: CardBrand.VISA,
  cardLast4: '4242',
  createdAt: '2099-12-13T10:00:00.000Z',
};

function LocationProbe({ name }: { name: string }) {
  const location = useLocation();
  return (
    <p>
      {name} {location.pathname}
    </p>
  );
}

function renderView(pnr = 'ABC234') {
  return render(
    <MemoryRouter initialEntries={[`/bookings/${pnr}`]}>
      <Routes>
        <Route path="/" element={<LocationProbe name="Búsqueda" />} />
        <Route path="/bookings/:pnrCode" element={<BookingConfirmationView />} />
      </Routes>
    </MemoryRouter>,
  );
}

const normalize = (s: string | null) => (s ?? '').replace(/\s+/g, ' ').trim();

async function openTicket() {
  const getBookingByPnr = vi.spyOn(bookingsService, 'getBookingByPnr').mockResolvedValue(BOOKING);
  renderView();
  await screen.findByRole('heading', { name: 'Compra confirmada', level: 1 });
  return { getBookingByPnr };
}

beforeEach(() => sessionStorage.setItem(SESSION_ID_STORAGE_KEY, SESSION_ID));

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
});

describe('BookingConfirmationView — loading (Q9)', () => {
  it('reads the booking with the PNR of the URL and this tab session, behind a skeleton', async () => {
    let resolve!: (value: BookingConfirmationDTO) => void;
    const spy = vi
      .spyOn(bookingsService, 'getBookingByPnr')
      .mockReturnValue(new Promise((r) => (resolve = r)));
    renderView();

    expect(spy).toHaveBeenCalledWith('ABC234', SESSION_ID, expect.any(AbortSignal));
    expect(screen.getByTestId('booking-skeleton')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Cargando tu boleto…');

    resolve(BOOKING);

    expect(
      await screen.findByRole('heading', { name: 'Compra confirmada', level: 1 }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('booking-skeleton')).not.toBeInTheDocument();
  });

  it.each([
    [404, 'Reserva no encontrada'],
    [400, 'Parámetros inválidos'],
  ])('a %i says the ticket was not found and links to the search', async (status, message) => {
    vi.spyOn(bookingsService, 'getBookingByPnr').mockRejectedValue(new ApiError(status, message));
    renderView('ZZZZZZ');

    expect(
      await screen.findByRole('heading', { name: 'Boleto no encontrado' }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Buscar otro vuelo' }));
    expect(screen.getByText('Búsqueda /')).toBeInTheDocument();
  });

  it('shows any other error and retries on demand', async () => {
    const spy = vi
      .spyOn(bookingsService, 'getBookingByPnr')
      .mockRejectedValueOnce(new ApiError(503, 'Servicio no disponible temporalmente'))
      .mockResolvedValueOnce(BOOKING);
    renderView();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Servicio no disponible temporalmente',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(
      await screen.findByRole('heading', { name: 'Compra confirmada', level: 1 }),
    ).toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('names the browser tab after the PNR', async () => {
    await openTicket();
    expect(document.title).toBe('SkySworn — Boleto ABC234');
  });
});

describe('BookingConfirmationView — ticket', () => {
  it('highlights the PNR', async () => {
    await openTicket();
    const pnr = screen.getByRole('region', { name: 'Código de reserva' });
    expect(within(pnr).getByTestId('pnr-code')).toHaveTextContent('ABC234');
  });

  it('"Copiar código" writes the PNR to the clipboard and tells screen readers', async () => {
    await openTicket();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

    await userEvent.click(screen.getByRole('button', { name: 'Copiar código' }));

    expect(writeText).toHaveBeenCalledWith('ABC234');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Código copiado'));
  });

  it('says so when the clipboard is not available', async () => {
    await openTicket();
    const writeText = vi.fn().mockRejectedValue(new Error('denied'));
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

    await userEvent.click(screen.getByRole('button', { name: 'Copiar código' }));

    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'No se pudo copiar, el código es ABC234',
      ),
    );
  });

  it('summarizes the flight in Colombia time', async () => {
    await openTicket();
    const flight = normalize(screen.getByTestId('booking-flight').textContent);
    expect(flight).toContain('SK013-1215');
    expect(flight).toContain('BOG → MDE');
    expect(flight).toContain('19:45');
    expect(flight).toContain('20:40');
  });

  it('lists every passenger with seat, class, price and extra baggage with the luggage icon', async () => {
    await openTicket();
    const passengers = within(screen.getByRole('region', { name: 'Pasajeros' })).getAllByRole(
      'listitem',
    );

    expect(passengers).toHaveLength(2);
    expect(normalize(passengers[0].textContent)).toBe(
      '1A — Business Ana Pérez $ 496.800 1 maleta adicional $ 120.000',
    );
    expect(normalize(passengers[1].textContent)).toBe(
      '10C — Economy Luis Gómez $ 276.000 Sin equipaje adicional',
    );
    expect(within(passengers[0]).getByTestId('icon-luggage')).toBeInTheDocument();
    expect(within(passengers[1]).getByTestId('icon-luggage')).toBeInTheDocument();
  });

  it('shows the masked card and the totals paid in COP', async () => {
    await openTicket();
    expect(screen.getByTestId('booking-card')).toHaveTextContent('VISA •••• 4242');
    expect(normalize(screen.getByTestId('booking-seats').textContent)).toBe(
      'Asientos (2) $ 772.800',
    );
    expect(normalize(screen.getByTestId('booking-baggage').textContent)).toBe(
      'Maletas adicionales (1) $ 120.000',
    );
    expect(normalize(screen.getByTestId('booking-total').textContent)).toBe(
      'Total pagado $ 892.800',
    );
  });

  it('links to a new search', async () => {
    await openTicket();
    await userEvent.click(screen.getByRole('link', { name: 'Buscar otro vuelo' }));
    expect(screen.getByText('Búsqueda /')).toBeInTheDocument();
  });
});
