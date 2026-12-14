import { useEffect, useId, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { BookingConfirmationDTO, BookingItemDTO } from '@skysworn/shared';
import { BrandIcon } from '../../components/ui/BrandIcon';
import { Button } from '../../components/ui/Button';
import { buttonClassName } from '../../components/ui/buttonStyles';
import { Skeleton } from '../../components/ui/Skeleton';
import { useSessionId } from '../../hooks/useSessionId';
import { toApiError, type ApiError } from '../../services/api.client';
import { getBookingByPnr } from '../../services/bookings.service';
import { formatDepartureDay, formatPrice, formatTime } from '../flights/format';
import { SEAT_CLASS_LABELS } from '../seats/seatAppearance';

type ViewState =
  | { kind: 'loading' }
  | { kind: 'error'; error: ApiError }
  | { kind: 'ready'; booking: BookingConfirmationDTO };

const CARD_CLASS = 'rounded-sw-lg border border-sw-border bg-sw-white p-4 shadow-sw-card sm:p-6';
const ROW = 'flex items-baseline justify-between gap-4 text-sm text-sw-charcoal';

function baggageLabel(count: number): string {
  if (count === 0) return 'Sin equipaje adicional';
  return count === 1 ? '1 maleta adicional' : `${count} maletas adicionales`;
}

/**
 * Q9: the ticket is always read from `GET /api/bookings/:pnrCode`, right after the purchase and
 * after F5 alike. Only the tab that bought it can read it (its session id).
 */
export function BookingConfirmationView() {
  const { pnrCode = '' } = useParams();
  const { sessionId } = useSessionId();
  const [state, setState] = useState<ViewState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState({ kind: 'loading' });
    getBookingByPnr(pnrCode, sessionId, controller.signal)
      .then((booking) => setState({ kind: 'ready', booking }))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ kind: 'error', error: toApiError(error) });
      });
    return () => controller.abort();
  }, [pnrCode, sessionId, attempt]);

  // A malformed PNR (400) is a ticket that does not exist either.
  const notFound =
    state.kind === 'error' && (state.error.status === 404 || state.error.status === 400);

  return (
    <div className="flex flex-col gap-6">
      {state.kind === 'loading' && (
        <>
          <p role="status" className="sr-only">
            Cargando tu boleto…
          </p>
          <BookingSkeleton />
        </>
      )}

      {notFound && (
        <section className="flex flex-col items-start gap-4 rounded-sw-md bg-sw-white p-6 shadow-sw-card">
          <h1 className="text-2xl font-bold text-sw-red sm:text-3xl">Boleto no encontrado</h1>
          <Link to="/" className={buttonClassName('secondary')}>
            Buscar otro vuelo
          </Link>
        </section>
      )}

      {state.kind === 'error' && !notFound && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-sw-md border border-sw-red bg-sw-white p-4 text-sw-red"
        >
          <p className="font-semibold">{state.error.message}</p>
          <Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>
            Reintentar
          </Button>
        </div>
      )}

      {state.kind === 'ready' && <Ticket booking={state.booking} />}
    </div>
  );
}

function BookingSkeleton() {
  return (
    <div data-testid="booking-skeleton" className="flex flex-col gap-6">
      <Skeleton className="h-8 w-64" />
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <div className="flex w-full max-w-2xl flex-col gap-3 rounded-sw-lg bg-sw-white p-6 shadow-sw-card">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-11 w-full" />
          ))}
        </div>
        <Skeleton className="h-56 w-full max-w-2xl lg:w-80" />
      </div>
    </div>
  );
}

function Ticket({ booking }: { booking: BookingConfirmationDTO }) {
  const pnrTitleId = useId();
  const passengersTitleId = useId();
  const paymentTitleId = useId();
  const [copyMessage, setCopyMessage] = useState('');
  const { flight, items } = booking;
  const bagCount = items.reduce((sum, item) => sum + item.extraBaggageCount, 0);

  useEffect(() => {
    const previous = document.title;
    document.title = `SkySworn — Boleto ${booking.pnrCode}`;
    return () => {
      document.title = previous;
    };
  }, [booking.pnrCode]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(booking.pnrCode);
      setCopyMessage('Código copiado');
    } catch {
      setCopyMessage(`No se pudo copiar, el código es ${booking.pnrCode}`);
    }
  };

  return (
    <>
      <header className="flex items-center gap-2.5">
        <BrandIcon name="seat" className="h-7 w-7 text-sw-red" />
        <h1 className="text-2xl font-bold text-sw-red sm:text-3xl">Compra confirmada</h1>
      </header>

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <div className="flex w-full max-w-2xl flex-col gap-6">
          <section aria-labelledby={pnrTitleId} className={`flex flex-col gap-3 ${CARD_CLASS}`}>
            <h2 id={pnrTitleId} className="text-sm font-semibold text-sw-muted">
              Código de reserva
            </h2>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <p
                data-testid="pnr-code"
                className="font-heading text-4xl font-bold tracking-widest text-sw-red"
              >
                {booking.pnrCode}
              </p>
              <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
                {/* Always in the accessibility tree, so the first message is announced too. */}
                <p
                  role="status"
                  aria-live="polite"
                  className={copyMessage ? 'text-sm font-semibold text-sw-charcoal' : 'sr-only'}
                >
                  {copyMessage}
                </p>
                <Button variant="secondary" onClick={() => void copy()}>
                  Copiar código
                </Button>
              </div>
            </div>
            <p
              data-testid="booking-flight"
              className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-sw-border pt-3 text-sm text-sw-muted"
            >
              <span className="font-semibold text-sw-charcoal">{flight.flightNumber}</span>{' '}
              <span className="font-semibold text-sw-charcoal">
                {flight.origin} → {flight.destination}
              </span>{' '}
              <span>
                {formatDepartureDay(flight.departureTime)} · {formatTime(flight.departureTime)} –{' '}
                {formatTime(flight.arrivalTime)} (hora Colombia)
              </span>
            </p>
          </section>

          <section aria-labelledby={passengersTitleId} className="flex flex-col gap-4">
            <h2 id={passengersTitleId} className="font-heading text-xl font-bold text-sw-charcoal">
              Pasajeros
            </h2>
            <ul className="flex flex-col gap-4">
              {items.map((item) => (
                <PassengerItem key={item.seatId} item={item} />
              ))}
            </ul>
          </section>
        </div>

        <section
          aria-labelledby={paymentTitleId}
          className="flex w-full max-w-2xl flex-col gap-3 rounded-sw-lg border border-sw-border bg-sw-white p-4 shadow-sw-card sm:p-6 lg:sticky lg:top-6 lg:w-80 lg:gap-4"
        >
          <h2 id={paymentTitleId} className="font-heading text-lg font-bold text-sw-charcoal">
            Pago
          </h2>
          <p
            data-testid="booking-card"
            className="flex items-center gap-2 text-sm font-semibold text-sw-charcoal"
          >
            <BrandIcon name="lock" className="h-5 w-5 text-sw-red" />
            {booking.cardBrand} •••• {booking.cardLast4}
          </p>
          <p data-testid="booking-seats" className={ROW}>
            <span>Asientos ({items.length})</span>{' '}
            <span className="tabular-nums">{formatPrice(booking.seatsSubtotalCop)}</span>
          </p>
          <p data-testid="booking-baggage" className={ROW}>
            <span>Maletas adicionales ({bagCount})</span>{' '}
            <span className="tabular-nums">{formatPrice(booking.baggageTotalCop)}</span>
          </p>
          <p
            data-testid="booking-total"
            className="flex items-baseline justify-between gap-4 border-t border-sw-border pt-3"
          >
            <span className="font-heading font-semibold text-sw-charcoal">Total pagado</span>{' '}
            <span className="font-heading text-xl font-bold tabular-nums text-sw-red">
              {formatPrice(booking.totalAmountCop)}
            </span>
          </p>
          <Link to="/" className={buttonClassName('primary', 'w-full')}>
            Buscar otro vuelo
          </Link>
        </section>
      </div>
    </>
  );
}

function PassengerItem({ item }: { item: BookingItemDTO }) {
  return (
    <li className={`flex flex-col gap-3 ${CARD_CLASS}`}>
      <div className="flex items-baseline justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h3 className="font-heading text-lg font-bold text-sw-charcoal">
            {item.seatNumber} — {SEAT_CLASS_LABELS[item.seatClass]}
          </h3>{' '}
          <p className="text-sw-charcoal">{item.passengerFullName}</p>
        </div>{' '}
        <span className="tabular-nums text-sw-charcoal">{formatPrice(item.seatPriceCop)}</span>
      </div>{' '}
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-sw-charcoal">
        <BrandIcon name="luggage" className="h-5 w-5 text-sw-red" />
        <span>{baggageLabel(item.extraBaggageCount)}</span>
        {item.baggageFeeCop > 0 && (
          <>
            {' '}
            <span className="tabular-nums text-sw-muted">{formatPrice(item.baggageFeeCop)}</span>
          </>
        )}
      </p>
    </li>
  );
}
