import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
  type BookingConfirmationDTO,
  type FlightSeatMapDTO,
  type SeatDTO,
} from '@skysworn/shared';
import { SESSION_ID_STORAGE_KEY } from '../../hooks/useSessionId';
import { ApiError } from '../../services/api.client';
import * as bookingsService from '../../services/bookings.service';
import { resetServerClock } from '../../services/serverClock';
import * as seatsService from '../../services/seats.service';
import { lastSocket } from '../../test/fakeSocket';
import { buildSeatMap, FLIGHT_ID, LOCKED_BY_OTHER } from '../../test/seatMap';
import { CheckoutView } from './CheckoutView';

const SESSION_ID = '0f8e3b1c-6a2d-4c55-9e7a-2b1f4d6c8a90';
const OTHER_HASH = 'b'.repeat(64);
const FAR_EXPIRY = '2099-12-13T10:05:00.000Z';

function LocationProbe({ name }: { name: string }) {
  const location = useLocation();
  return (
    <p>
      {name} {location.pathname}
      {location.search}
    </p>
  );
}

function renderView(search = '?passengers=2') {
  return render(
    <MemoryRouter initialEntries={[`/flights/${FLIGHT_ID}/checkout${search}`]}>
      <Routes>
        <Route path="/" element={<LocationProbe name="Búsqueda" />} />
        <Route path="/flights/:flightId/seats" element={<LocationProbe name="Mapa" />} />
        <Route path="/flights/:flightId/checkout" element={<CheckoutView />} />
        <Route path="/bookings/:pnrCode" element={<LocationProbe name="Boleto" />} />
      </Routes>
    </MemoryRouter>,
  );
}

const normalize = (s: string | null) => (s ?? '').replace(/\s+/g, ' ').trim();

let myHash: string;

beforeAll(async () => {
  myHash = await hashSessionId(SESSION_ID);
});

beforeEach(() => sessionStorage.setItem(SESSION_ID_STORAGE_KEY, SESSION_ID));

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  sessionStorage.clear();
  resetServerClock();
});

const mine = (lockExpiresAt = FAR_EXPIRY): Partial<SeatDTO> => ({
  status: SeatStatus.LOCKED,
  lockedBy: myHash,
  lockExpiresAt,
});

const seatId = (seatNumber: string) =>
  (buildSeatMap().seats.find((s) => s.seatNumber === seatNumber) as SeatDTO).id;

const card = (title: string) => screen.getByRole('region', { name: title });
const summary = () => screen.getByRole('region', { name: 'Resumen de compra' });
const payButton = () => screen.getByRole('button', { name: 'Confirmar y pagar' });
const summaryRow = (testId: string) => normalize(within(summary()).getByTestId(testId).textContent);

async function openCheckout(
  overrides: Record<string, Partial<SeatDTO>> = { '1A': mine(), '10C': mine() },
  flight: Partial<Omit<FlightSeatMapDTO, 'seats'>> = {},
  search = '?passengers=2',
) {
  const getSeatMap = vi
    .spyOn(seatsService, 'getSeatMap')
    .mockResolvedValue(buildSeatMap(overrides, flight));
  renderView(search);
  await screen.findByRole('heading', { name: 'Completa tu compra' });
  return { getSeatMap, socket: lastSocket() };
}

async function fillPassenger(title: string, fullName: string, documentNumber: string) {
  await userEvent.type(within(card(title)).getByLabelText('Nombre completo'), fullName);
  await userEvent.type(within(card(title)).getByLabelText('Número de documento'), documentNumber);
}

async function fillPayment(
  values: Partial<Record<'email' | 'holder' | 'number' | 'expiry' | 'cvv', string>> = {},
) {
  const filled = {
    email: 'ana@example.com',
    holder: 'Ana Pérez',
    number: '4242424242424242',
    expiry: '12/99',
    cvv: '123',
    ...values,
  };
  await userEvent.type(screen.getByLabelText('Correo de contacto'), filled.email);
  await userEvent.type(screen.getByLabelText('Titular de la tarjeta'), filled.holder);
  await userEvent.type(screen.getByLabelText('Número de tarjeta'), filled.number);
  await userEvent.type(screen.getByLabelText('Vencimiento (MM/AA)'), filled.expiry);
  await userEvent.type(screen.getByLabelText('CVV'), filled.cvv);
}

describe('CheckoutView — loading and empty states', () => {
  it('shows a skeleton, then the flight summary and the countdown', async () => {
    let resolve!: (value: FlightSeatMapDTO) => void;
    const spy = vi
      .spyOn(seatsService, 'getSeatMap')
      .mockReturnValue(new Promise((r) => (resolve = r)));
    renderView();

    expect(spy).toHaveBeenCalledWith(FLIGHT_ID, expect.any(AbortSignal));
    expect(screen.getByTestId('checkout-skeleton')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Cargando tu compra…');

    resolve(buildSeatMap({ '1A': mine() }));

    expect(await screen.findByRole('heading', { name: 'Completa tu compra' })).toBeInTheDocument();
    expect(screen.queryByTestId('checkout-skeleton')).not.toBeInTheDocument();
    const flightSummary = screen.getByTestId('flight-summary');
    expect(flightSummary).toHaveTextContent('SK013-1215');
    expect(flightSummary).toHaveTextContent('BOG → MDE');
    expect(screen.getByRole('timer')).toBeInTheDocument();
  });

  it('without own locks, says so and links back to the seat map with the same passengers', async () => {
    vi.spyOn(seatsService, 'getSeatMap').mockResolvedValue(buildSeatMap({ '1A': LOCKED_BY_OTHER }));
    renderView('?passengers=3');

    expect(
      await screen.findByRole('heading', { name: 'No tienes asientos reservados en este vuelo' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirmar y pagar' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Volver al mapa de asientos' }));
    expect(screen.getByText(`Mapa /flights/${FLIGHT_ID}/seats?passengers=3`)).toBeInTheDocument();
  });

  it('an own lock that already expired on the server clock does not count', async () => {
    vi.spyOn(seatsService, 'getSeatMap').mockResolvedValue(
      buildSeatMap({ '1A': mine('2000-01-01T00:00:00.000Z') }),
    );
    renderView();

    expect(
      await screen.findByRole('heading', { name: 'No tienes asientos reservados en este vuelo' }),
    ).toBeInTheDocument();
  });

  it('explains when the flight does not exist', async () => {
    vi.spyOn(seatsService, 'getSeatMap').mockRejectedValue(
      new ApiError(404, 'Vuelo no encontrado'),
    );
    renderView();

    expect(await screen.findByRole('heading', { name: 'Vuelo no encontrado' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
  });

  it('shows the API error and retries on demand', async () => {
    const spy = vi
      .spyOn(seatsService, 'getSeatMap')
      .mockRejectedValueOnce(new ApiError(503, 'Servicio no disponible temporalmente'))
      .mockResolvedValueOnce(buildSeatMap({ '1A': mine() }));
    renderView();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Servicio no disponible temporalmente',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByRole('heading', { name: 'Completa tu compra' })).toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('a non-API failure gets a generic message', async () => {
    vi.spyOn(seatsService, 'getSeatMap').mockRejectedValue(new TypeError('boom'));
    renderView();

    expect(await screen.findByRole('alert')).toHaveTextContent('Ocurrió un error inesperado');
  });

  it('names the browser tab after the view and restores it on leave', async () => {
    document.title = 'SkySworn — Asientos';
    vi.spyOn(seatsService, 'getSeatMap').mockResolvedValue(buildSeatMap({ '1A': mine() }));
    const { unmount } = renderView();
    await screen.findByRole('heading', { name: 'Completa tu compra' });
    expect(document.title).toBe('SkySworn — Pago');
    unmount();
    expect(document.title).toBe('SkySworn — Asientos');
  });

  it('always links back to the seat map, keeping the passengers', async () => {
    await openCheckout();
    await userEvent.click(screen.getAllByRole('link', { name: 'Volver al mapa de asientos' })[0]);
    expect(screen.getByText(`Mapa /flights/${FLIGHT_ID}/seats?passengers=2`)).toBeInTheDocument();
  });
});

describe('CheckoutView — passengers and baggage', () => {
  it('shows one card per own seat, in cabin order, and none for other seats', async () => {
    await openCheckout({ '10C': mine(), '1A': mine(), '2B': LOCKED_BY_OTHER });

    expect(
      screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent),
    ).toEqual(['1A — Business', '10C — Economy']);
    expect(screen.getByRole('region', { name: '1A — Business' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: '10C — Economy' })).toBeInTheDocument();
  });

  it('each card has name, document and a 0–2 baggage choice with the luggage icon and the fee', async () => {
    await openCheckout({ '1A': mine() }, { extraBaggageFeeCop: 95_000 });

    const passenger = card('1A — Business');
    expect(within(passenger).getByLabelText('Nombre completo')).toHaveValue('');
    expect(within(passenger).getByLabelText('Número de documento')).toHaveValue('');
    const baggage = within(passenger).getByRole('radiogroup', { name: 'Equipaje adicional' });
    expect(
      within(baggage)
        .getAllByRole('radio')
        .map((radio) => radio.textContent),
    ).toEqual(['Sin maletas', '1 maleta', '2 maletas']);
    expect(within(baggage).getByRole('radio', { name: 'Sin maletas' })).toBeChecked();
    expect(within(passenger).getByTestId('icon-luggage')).toBeInTheDocument();
    expect(normalize(within(passenger).getByTestId('baggage-fee').textContent)).toBe(
      '$ 95.000 por maleta de 23 kg',
    );
  });

  it('the summary adds seats and baggage into the total, live', async () => {
    await openCheckout();

    expect(summaryRow('seats-subtotal')).toBe('Asientos (2) $ 772.800');
    expect(summaryRow('baggage-subtotal')).toBe('Maletas adicionales (0) $ 0');
    expect(summaryRow('checkout-total')).toBe('Total $ 772.800');

    await userEvent.click(within(card('1A — Business')).getByRole('radio', { name: '2 maletas' }));

    expect(summaryRow('baggage-subtotal')).toBe('Maletas adicionales (2) $ 240.000');
    expect(summaryRow('checkout-total')).toBe('Total $ 1.012.800');

    await userEvent.click(within(card('10C — Economy')).getByRole('radio', { name: '1 maleta' }));

    expect(summaryRow('baggage-subtotal')).toBe('Maletas adicionales (3) $ 360.000');
    expect(summaryRow('checkout-total')).toBe('Total $ 1.132.800');

    await userEvent.click(
      within(card('1A — Business')).getByRole('radio', { name: 'Sin maletas' }),
    );

    expect(summaryRow('baggage-subtotal')).toBe('Maletas adicionales (1) $ 120.000');
    expect(summaryRow('checkout-total')).toBe('Total $ 892.800');
  });

  it('shows the passenger errors inline once the field is left', async () => {
    await openCheckout({ '1A': mine() });
    const passenger = card('1A — Business');
    const name = within(passenger).getByLabelText('Nombre completo');
    const document = within(passenger).getByLabelText('Número de documento');

    await userEvent.type(name, 'Ana 3');
    expect(within(passenger).queryByText(/Usa solo letras/)).not.toBeInTheDocument();
    await userEvent.type(document, '12.3');
    await userEvent.tab();

    expect(name).toHaveAccessibleDescription("Usa solo letras, espacios, ' y -");
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(document).toHaveAccessibleDescription(
      'Usa de 5 a 20 letras o números, sin espacios ni símbolos',
    );

    await userEvent.clear(name);
    await userEvent.type(name, 'Ana Pérez');

    expect(name).not.toHaveAccessibleDescription();
    expect(name).toHaveAttribute('aria-invalid', 'false');
  });
});

describe('CheckoutView — simulated payment', () => {
  it('states that the payment is simulated', async () => {
    await openCheckout();
    expect(screen.getByRole('note')).toHaveTextContent(
      'Pago simulado — no se realizará ningún cargo real',
    );
  });

  it('groups the card number while typing: 4-4-4-4, or 4-6-5 on AMEX', async () => {
    await openCheckout();
    const number = screen.getByLabelText('Número de tarjeta');

    await userEvent.type(number, '4242424242424242');
    expect(number).toHaveValue('4242 4242 4242 4242');

    await userEvent.clear(number);
    await userEvent.type(number, '378282246310005');
    expect(number).toHaveValue('3782 822463 10005');

    const expiry = screen.getByLabelText('Vencimiento (MM/AA)');
    await userEvent.type(expiry, '1230');
    expect(expiry).toHaveValue('12/30');
  });

  it.each([
    [{ number: '4242424242424241' }, 'Número de tarjeta', 'Número de tarjeta inválido'],
    [{ expiry: '01/20' }, 'Vencimiento (MM/AA)', 'La tarjeta está vencida'],
    [{ cvv: '1234' }, 'CVV', 'El CVV tiene 3 dígitos'],
    [{ number: '378282246310005', cvv: '123' }, 'CVV', 'El CVV tiene 4 dígitos'],
    [{ email: 'ana@' }, 'Correo de contacto', 'Ingresa un correo válido'],
    [{ holder: 'A' }, 'Titular de la tarjeta', 'Usa de 2 a 60 letras, como aparece en la tarjeta'],
  ])('an invalid field %j shows its error inline', async (values, label, message) => {
    await openCheckout({ '1A': mine() });
    await fillPayment(values);
    await userEvent.tab();

    expect(screen.getByLabelText(label)).toHaveAccessibleDescription(message);
  });

  it('"Confirmar y pagar" stays disabled until every field is valid', async () => {
    await openCheckout();
    expect(payButton()).toBeDisabled();

    await fillPassenger('1A — Business', 'Ana Pérez', '1032456789');
    await fillPayment();
    expect(payButton()).toBeDisabled();

    await fillPassenger('10C — Economy', 'Luis Gómez', 'AB12345');
    expect(payButton()).toBeEnabled();

    await userEvent.clear(screen.getByLabelText('CVV'));
    expect(payButton()).toBeDisabled();
  });
});

describe('CheckoutView — summary in view and missing fields (S5)', () => {
  const missingHint = (text: string | RegExp = /^Falta/) =>
    within(summary()).getByRole('button', { name: text });

  it('the countdown lives in the purchase summary, the one landmark that stays in view', async () => {
    await openCheckout();

    expect(screen.getAllByRole('timer')).toHaveLength(1);
    expect(within(summary()).getByRole('timer')).toBeInTheDocument();
  });

  it('a disabled "Confirmar y pagar" says how many fields are still missing', async () => {
    await openCheckout();
    expect(payButton()).toBeDisabled();
    expect(payButton()).toHaveAccessibleDescription('Faltan 9 datos');

    await fillPassenger('1A — Business', 'Ana Pérez', '1032456789');
    expect(missingHint()).toHaveTextContent('Faltan 7 datos');

    await fillPassenger('10C — Economy', 'Luis Gómez', 'AB12345');
    await fillPayment();
    await userEvent.clear(screen.getByLabelText('CVV'));
    expect(missingHint()).toHaveTextContent('Falta 1 dato');
    expect(payButton()).toHaveAccessibleDescription('Falta 1 dato');

    await userEvent.type(screen.getByLabelText('CVV'), '123');
    expect(payButton()).toBeEnabled();
    expect(payButton()).not.toHaveAccessibleDescription();
    expect(within(summary()).queryByRole('button', { name: /^Falta/ })).not.toBeInTheDocument();
  });

  it('the hint reveals every missing field and focuses the first one', async () => {
    await openCheckout();
    await fillPassenger('1A — Business', 'Ana Pérez', '1032456789');

    await userEvent.click(missingHint('Faltan 7 datos'));

    const firstMissing = within(card('10C — Economy')).getByLabelText('Nombre completo');
    expect(firstMissing).toHaveFocus();
    expect(firstMissing).toHaveAttribute('aria-invalid', 'true');
    expect(firstMissing).toHaveAccessibleDescription();
    for (const label of [
      'Correo de contacto',
      'Titular de la tarjeta',
      'Número de tarjeta',
      'Vencimiento (MM/AA)',
      'CVV',
    ]) {
      expect(screen.getByLabelText(label)).toHaveAttribute('aria-invalid', 'true');
    }
    expect(within(card('1A — Business')).getByLabelText('Nombre completo')).toHaveAttribute(
      'aria-invalid',
      'false',
    );
  });

  it('a cancelled flight shows its alert instead of the hint', async () => {
    await openCheckout(undefined, { status: FlightStatus.CANCELLED });

    expect(within(summary()).queryByRole('button', { name: /^Falta/ })).not.toBeInTheDocument();
    expect(payButton()).not.toHaveAccessibleDescription();
  });
});

describe('CheckoutView — losing the locks', () => {
  const T0 = Date.parse('2099-12-13T10:00:00.000Z');

  async function openWithClock(overrides: Record<string, Partial<SeatDTO>>) {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(T0);
    return openCheckout(overrides);
  }

  const expiresIn = (ms: number) => mine(new Date(T0 + ms).toISOString());

  async function expectLockedOut(message: string) {
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(message);
    expect(within(alert).getByRole('link', { name: 'Volver al mapa de asientos' })).toHaveAttribute(
      'href',
      `/flights/${FLIGHT_ID}/seats?passengers=2`,
    );
    expect(payButton()).toBeDisabled();
  }

  it('at 00:00 the payment is disabled, the form keeps what was typed and the alert links back', async () => {
    await openWithClock({ '1A': expiresIn(5000), '10C': expiresIn(240_000) });
    expect(screen.getByRole('timer')).toHaveTextContent('00:05');
    await userEvent.type(
      within(card('1A — Business')).getByLabelText('Nombre completo'),
      'Ana Pérez',
    );

    act(() => vi.advanceTimersByTime(5100));

    expect(screen.getByRole('timer')).toHaveTextContent('00:00');
    await expectLockedOut('Se venció el tiempo de reserva del asiento 1A');
    expect(within(card('1A — Business')).getByLabelText('Nombre completo')).toHaveValue(
      'Ana Pérez',
    );
  });

  it('a seat.released EXPIRED of an own seat locks the payment out', async () => {
    const { socket } = await openCheckout();

    act(() =>
      socket.serverSend(SEAT_RELEASED, {
        flightId: FLIGHT_ID,
        seatId: seatId('10C'),
        reason: SeatReleaseReason.EXPIRED,
      }),
    );

    await expectLockedOut('Se venció el tiempo de reserva del asiento 10C');
  });

  it('any other release of an own seat, or a lock by someone else, also locks it out', async () => {
    const { socket } = await openCheckout();

    act(() => {
      socket.serverSend(SEAT_RELEASED, {
        flightId: FLIGHT_ID,
        seatId: seatId('1A'),
        reason: SeatReleaseReason.MANUAL,
      });
      socket.serverSend(SEAT_LOCKED, {
        flightId: FLIGHT_ID,
        seatId: seatId('10C'),
        lockedBy: OTHER_HASH,
        lockExpiresAt: FAR_EXPIRY,
      });
    });

    await expectLockedOut('Ya no tienes reservados los asientos 1A y 10C');
  });

  it('a seat.booked of an own seat (bought in another tab) locks the payment out (S4)', async () => {
    const { socket } = await openCheckout();

    act(() => socket.serverSend(SEAT_BOOKED, { flightId: FLIGHT_ID, seatIds: [seatId('10C')] }));

    await expectLockedOut('Ya no tienes reservado el asiento 10C');
  });

  it('a seat.booked of other seats or another flight changes nothing (S4)', async () => {
    const { socket } = await openCheckout();

    act(() => {
      socket.serverSend(SEAT_BOOKED, { flightId: FLIGHT_ID, seatIds: [seatId('5D')] });
      socket.serverSend(SEAT_BOOKED, {
        flightId: '33333333-3333-4333-8333-333333333333',
        seatIds: [seatId('1A')],
      });
    });

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(payButton()).toBeInTheDocument();
  });

  it('ignores events about other seats or other flights', async () => {
    const { socket } = await openCheckout();
    const elsewhere = '33333333-3333-4333-8333-333333333333';

    act(() => {
      socket.serverSend(SEAT_RELEASED, {
        flightId: FLIGHT_ID,
        seatId: seatId('5D'),
        reason: SeatReleaseReason.EXPIRED,
      });
      socket.serverSend(SEAT_RELEASED, {
        flightId: elsewhere,
        seatId: seatId('1A'),
        reason: SeatReleaseReason.EXPIRED,
      });
      socket.serverSend(SEAT_LOCKED, {
        flightId: FLIGHT_ID,
        seatId: seatId('1A'),
        lockedBy: myHash,
        lockExpiresAt: FAR_EXPIRY,
      });
      socket.serverSend(FLIGHT_STATUS_CHANGED, {
        flightId: elsewhere,
        status: FlightStatus.CANCELLED,
      });
    });

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('joins the flight room', async () => {
    const { socket } = await openCheckout();
    act(() => socket.serverSend('connect'));
    expect(socket.emitted).toContainEqual([FLIGHT_JOIN, { flightId: FLIGHT_ID }]);
  });

  it('a live cancellation disables the payment and links to the search', async () => {
    const { socket } = await openCheckout();

    act(() =>
      socket.serverSend(FLIGHT_STATUS_CHANGED, {
        flightId: FLIGHT_ID,
        status: FlightStatus.CANCELLED,
      }),
    );

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      'Este vuelo fue cancelado. Ya no es posible completar la compra.',
    );
    expect(within(screen.getByTestId('flight-summary')).getByText('Cancelado')).toBeInTheDocument();
    expect(payButton()).toBeDisabled();
    await userEvent.click(within(alert).getByRole('link', { name: 'Volver a la búsqueda' }));
    expect(screen.getByText('Búsqueda /')).toBeInTheDocument();
  });

  it('a flight that is already cancelled on load shows the same alert', async () => {
    await openCheckout(undefined, { status: FlightStatus.CANCELLED });
    expect(await screen.findByRole('alert')).toHaveTextContent('Este vuelo fue cancelado');
  });

  it('a delay only updates the status badge', async () => {
    const { socket } = await openCheckout();

    act(() =>
      socket.serverSend(FLIGHT_STATUS_CHANGED, {
        flightId: FLIGHT_ID,
        status: FlightStatus.DELAYED,
      }),
    );

    expect(within(screen.getByTestId('flight-summary')).getByText('Retrasado')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('after a reconnect, reads the map again and notices a lock lost while offline', async () => {
    const { getSeatMap, socket } = await openCheckout();
    getSeatMap.mockResolvedValueOnce(buildSeatMap({ '1A': mine() }));

    act(() => {
      socket.serverSend('disconnect', 'transport close');
      socket.serverSend('connect');
    });

    await waitFor(() => expect(getSeatMap).toHaveBeenCalledTimes(2));
    await expectLockedOut('Ya no tienes reservado el asiento 10C');
    expect(screen.getByRole('region', { name: '10C — Economy' })).toBeInTheDocument();
  });

  it('a failed refresh after a reconnect keeps the checkout as it was', async () => {
    const { getSeatMap, socket } = await openCheckout();
    getSeatMap.mockRejectedValueOnce(new ApiError(0, 'No se pudo conectar con el servidor'));

    act(() => {
      socket.serverSend('disconnect', 'transport close');
      socket.serverSend('connect');
    });
    await act(async () => undefined);

    expect(screen.getByRole('heading', { name: 'Completa tu compra' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('CheckoutView — purchase (S2)', () => {
  const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  async function openFilled() {
    const opened = await openCheckout();
    await fillPassenger('1A — Business', 'Ana Pérez', '1032456789');
    await fillPassenger('10C — Economy', 'Luis Gómez', 'ab12345');
    await userEvent.click(within(card('10C — Economy')).getByRole('radio', { name: '1 maleta' }));
    await fillPayment();
    return opened;
  }

  it('sends the booking with the session and an idempotency key, busy while in flight, then opens the ticket', async () => {
    await openFilled();
    let resolve!: (value: BookingConfirmationDTO) => void;
    const createBooking = vi
      .spyOn(bookingsService, 'createBooking')
      .mockReturnValue(new Promise((r) => (resolve = r)));

    await userEvent.click(payButton());

    expect(payButton()).toHaveAttribute('aria-busy', 'true');
    expect(payButton()).toBeDisabled();
    expect(createBooking).toHaveBeenCalledTimes(1);
    const [body, headers] = createBooking.mock.calls[0];
    expect(body).toEqual({
      flightId: FLIGHT_ID,
      contactEmail: 'ana@example.com',
      passengers: [
        {
          seatId: seatId('1A'),
          fullName: 'Ana Pérez',
          documentNumber: '1032456789',
          extraBaggageCount: 0,
        },
        {
          seatId: seatId('10C'),
          fullName: 'Luis Gómez',
          documentNumber: 'ab12345',
          extraBaggageCount: 1,
        },
      ],
      payment: {
        cardHolder: 'Ana Pérez',
        cardNumber: '4242424242424242',
        expiry: '12/99',
        cvv: '123',
      },
    });
    expect(headers).toEqual({
      sessionId: SESSION_ID,
      idempotencyKey: expect.stringMatching(UUID_V4),
    });

    await act(async () => resolve({ pnrCode: 'ABC234' } as BookingConfirmationDTO));

    expect(await screen.findByText('Boleto /bookings/ABC234')).toBeInTheDocument();
  });

  it('the seat.booked of its own purchase, arriving before the answer, is not a loss (K2)', async () => {
    const { socket } = await openFilled();
    let resolve!: (value: BookingConfirmationDTO) => void;
    vi.spyOn(bookingsService, 'createBooking').mockReturnValue(new Promise((r) => (resolve = r)));

    await userEvent.click(payButton());
    act(() =>
      socket.serverSend(SEAT_BOOKED, {
        flightId: FLIGHT_ID,
        seatIds: [seatId('1A'), seatId('10C')],
      }),
    );

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(payButton()).toHaveAttribute('aria-busy', 'true');

    await act(async () => resolve({ pnrCode: 'ABC234' } as BookingConfirmationDTO));

    expect(await screen.findByText('Boleto /bookings/ABC234')).toBeInTheDocument();
  });

  it('a 409 for lost locks names the seats, links back to the map and keeps what was typed (Q13)', async () => {
    await openFilled();
    vi.spyOn(bookingsService, 'createBooking').mockRejectedValue(
      new ApiError(409, 'Ya no tienes reservados estos asientos', [
        { field: 'seatIds', message: '10C' },
      ]),
    );

    await userEvent.click(payButton());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Ya no tienes reservado el asiento 10C');
    expect(within(alert).getByRole('link', { name: 'Volver al mapa de asientos' })).toHaveAttribute(
      'href',
      `/flights/${FLIGHT_ID}/seats?passengers=2`,
    );
    expect(payButton()).toBeDisabled();
    expect(payButton()).not.toHaveAttribute('aria-busy', 'true');
    expect(within(card('10C — Economy')).getByLabelText('Nombre completo')).toHaveValue(
      'Luis Gómez',
    );
  });

  it('a 400 puts each server error on its field', async () => {
    await openFilled();
    vi.spyOn(bookingsService, 'createBooking').mockRejectedValue(
      new ApiError(400, 'Parámetros inválidos', [
        {
          field: 'passengers.1.documentNumber',
          message: 'Usa de 5 a 20 letras o números, sin espacios ni símbolos',
        },
        { field: 'payment.expiry', message: 'La tarjeta está vencida' },
      ]),
    );

    await userEvent.click(payButton());

    await waitFor(() =>
      expect(screen.getByLabelText('Vencimiento (MM/AA)')).toHaveAccessibleDescription(
        'La tarjeta está vencida',
      ),
    );
    expect(
      within(card('10C — Economy')).getByLabelText('Número de documento'),
    ).toHaveAccessibleDescription('Usa de 5 a 20 letras o números, sin espacios ni símbolos');
    expect(
      within(card('1A — Business')).getByLabelText('Número de documento'),
    ).not.toHaveAccessibleDescription();
    expect(screen.getByRole('alert')).toHaveTextContent('Revisa los datos marcados');

    await userEvent.type(screen.getByLabelText('CVV'), '{backspace}3');
    expect(screen.getByLabelText('Vencimiento (MM/AA)')).not.toHaveAccessibleDescription();
  });

  it('any other failure is shown, and the retry reuses the same idempotency key', async () => {
    await openFilled();
    const createBooking = vi
      .spyOn(bookingsService, 'createBooking')
      .mockRejectedValueOnce(new ApiError(0, 'No se pudo conectar con el servidor'))
      .mockResolvedValueOnce({ pnrCode: 'XYZ789' } as BookingConfirmationDTO);

    await userEvent.click(payButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se pudo conectar con el servidor',
    );
    expect(payButton()).toBeEnabled();

    await userEvent.click(payButton());

    expect(await screen.findByText('Boleto /bookings/XYZ789')).toBeInTheDocument();
    expect(createBooking.mock.calls[1][1].idempotencyKey).toBe(
      createBooking.mock.calls[0][1].idempotencyKey,
    );
  });
});

describe('CheckoutView — idempotency & double-click (S3)', () => {
  const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const storageKey = `skysworn.bookingIdempotencyKey.${FLIGHT_ID}`;

  async function openFilled() {
    await openCheckout();
    await fillPassenger('1A — Business', 'Ana Pérez', '1032456789');
    await fillPassenger('10C — Economy', 'Luis Gómez', 'ab12345');
    await fillPayment();
  }

  it('persists the idempotency key per flight in sessionStorage across a remount (F5, Q11)', async () => {
    await openCheckout();
    const saved = sessionStorage.getItem(storageKey);
    expect(saved).toMatch(UUID_V4);
    cleanup();

    await openCheckout();
    expect(sessionStorage.getItem(storageKey)).toBe(saved);
  });

  it('clears the stored key after success so a later checkout gets a fresh key', async () => {
    await openFilled();
    const keyUsed = sessionStorage.getItem(storageKey);
    vi.spyOn(bookingsService, 'createBooking').mockResolvedValueOnce({
      pnrCode: 'ABC234',
    } as BookingConfirmationDTO);

    await userEvent.click(payButton());

    expect(await screen.findByText('Boleto /bookings/ABC234')).toBeInTheDocument();
    expect(sessionStorage.getItem(storageKey)).toBeNull();

    await openCheckout();
    const nextKey = sessionStorage.getItem(storageKey);
    expect(nextKey).toMatch(UUID_V4);
    expect(nextKey).not.toBe(keyUsed);
  });

  it('sends only one request on a synchronous double-click', async () => {
    await openFilled();
    let resolve!: (value: BookingConfirmationDTO) => void;
    const createBooking = vi
      .spyOn(bookingsService, 'createBooking')
      .mockReturnValue(new Promise((r) => (resolve = r)));

    const button = payButton();
    fireEvent.click(button);
    fireEvent.click(button);

    expect(createBooking).toHaveBeenCalledTimes(1);
    await act(async () => resolve({ pnrCode: 'ABC234' } as BookingConfirmationDTO));
    expect(await screen.findByText('Boleto /bookings/ABC234')).toBeInTheDocument();
  });
});
