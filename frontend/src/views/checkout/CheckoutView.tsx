import { useEffect, useId, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  cardNumberDigits,
  DEFAULT_PASSENGERS,
  FlightStatus,
  hashSessionId,
  parsePassengers,
  SeatReleaseReason,
  SeatStatus,
  type CreateBookingRequest,
  type FlightSeatMapDTO,
  type FlightStatusChangedPayload,
  type PaymentInput,
  type SeatDTO,
  type SeatBookedPayload,
  type SeatLockedPayload,
  type SeatReleasedPayload,
} from '@skysworn/shared';
import { BrandIcon } from '../../components/ui/BrandIcon';
import { Button } from '../../components/ui/Button';
import { buttonClassName, TEXT_LINK_CLASS } from '../../components/ui/buttonStyles';
import { useSeatMapSocket } from '../../hooks/useSeatMapSocket';
import { useStickyBottomClearance } from '../../hooks/useStickyBottomClearance';
import { useSessionId } from '../../hooks/useSessionId';
import { bookingPath, seatMapPath } from '../../routes';
import { toApiError, type ApiError } from '../../services/api.client';
import { createBooking } from '../../services/bookings.service';
import { getSeatMap } from '../../services/seats.service';
import { serverNow } from '../../services/serverClock';
import { FlightSummary } from '../seats/components/FlightSummary';
import { expiryMessage, lostLockMessage } from '../seats/lockMessages';
import {
  checkoutTotals,
  EMPTY_PASSENGER,
  EMPTY_PAYMENT,
  missingFieldCount,
  type PassengerDraft,
} from './checkoutForm';
import { clearIdempotencyKey, readOrCreateIdempotencyKey } from './idempotencyKey';
import { type FieldErrors, passengerFieldErrors, paymentFieldErrors } from './serverErrors';
import { CheckoutSkeleton } from './components/CheckoutSkeleton';
import { CheckoutSummaryPanel } from './components/CheckoutSummaryPanel';
import { PassengerFormCard } from './components/PassengerFormCard';
import { PaymentForm } from './components/PaymentForm';

type ViewState =
  | { kind: 'loading' }
  | { kind: 'error'; error: ApiError }
  /** `held`: this session's live locks when the checkout opened, in cabin order (Q5). */
  | { kind: 'ready'; map: FlightSeatMapDTO; held: SeatDTO[]; sessionHash: string };

/** Why a held seat can no longer be paid: its time ran out, or the lock ended otherwise. */
type LossReason = 'expired' | 'gone';

/** Largest delay accepted by 32-bit timers (2^31 - 1 ms, ~24.8 days). */
const MAX_TIMEOUT_MS = 2_147_483_647;
const NO_SEATS: SeatDTO[] = [];

function expiryOf(seat: SeatDTO): number {
  return seat.lockExpiresAt ? Date.parse(seat.lockExpiresAt) : -Infinity;
}

function isOwnLiveLock(seat: SeatDTO | undefined, sessionHash: string, now: number): boolean {
  return (
    seat?.status === SeatStatus.LOCKED && seat.lockedBy === sessionHash && expiryOf(seat) > now
  );
}

function ownLiveLocks(map: FlightSeatMapDTO, sessionHash: string): SeatDTO[] {
  const now = serverNow();
  return map.seats.filter((seat) => isOwnLiveLock(seat, sessionHash, now));
}

function lossMessage(seats: SeatDTO[], lost: ReadonlyMap<string, LossReason>): string {
  const seatNumbers = seats.map((seat) => seat.seatNumber);
  return seats.every((seat) => lost.get(seat.id) === 'expired')
    ? expiryMessage(seatNumbers)
    : lostLockMessage(seatNumbers);
}

const ALERT_CLASS =
  'flex flex-wrap items-center justify-between gap-3 rounded-sw-md border border-sw-red bg-sw-white p-4 text-sw-red';

export function CheckoutView() {
  const { flightId = '' } = useParams();
  const [searchParams] = useSearchParams();
  const passengerCount = parsePassengers(searchParams.get('passengers')) ?? DEFAULT_PASSENGERS;
  const backToMap = seatMapPath(flightId, passengerCount);
  const { sessionId } = useSessionId();
  const [state, setState] = useState<ViewState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [lost, setLost] = useState<ReadonlyMap<string, LossReason>>(new Map());
  const [drafts, setDrafts] = useState<ReadonlyMap<string, PassengerDraft>>(new Map());
  const [contactEmail, setContactEmail] = useState('');
  const [payment, setPayment] = useState<PaymentInput>(EMPTY_PAYMENT);
  // Q11: persisted per flight in sessionStorage across F5, cleared after a confirmed purchase.
  const [idempotencyKey, setIdempotencyKey] = useState(() => readOrCreateIdempotencyKey(flightId));
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [submitError, setSubmitError] = useState<string>();
  const [serverErrors, setServerErrors] = useState<FieldErrors>(new Map());
  const navigate = useNavigate();
  const held = state.kind === 'ready' ? state.held : NO_SEATS;

  useEffect(() => {
    setIdempotencyKey(readOrCreateIdempotencyKey(flightId));
  }, [flightId]);

  /** Server errors describe what was sent: any edit makes them stale. */
  const edited = () => {
    setServerErrors(new Map());
    setSubmitError(undefined);
  };

  const pay = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    const request: CreateBookingRequest = {
      flightId,
      contactEmail,
      passengers: held.map((seat) => ({
        seatId: seat.id,
        ...(drafts.get(seat.id) ?? EMPTY_PASSENGER),
      })),
      payment: { ...payment, cardNumber: cardNumberDigits(payment.cardNumber) },
    };
    setSubmitting(true);
    edited();
    try {
      const booking = await createBooking(request, { sessionId, idempotencyKey });
      clearIdempotencyKey(flightId);
      navigate(bookingPath(booking.pnrCode));
    } catch (error) {
      const apiError = toApiError(error);
      const lostNumbers = new Set(
        apiError.errors.filter((e) => e.field === 'seatIds').map((e) => e.message),
      );
      const lostIds = held.filter((seat) => lostNumbers.has(seat.seatNumber)).map((s) => s.id);
      if (apiError.status === 409 && lostIds.length > 0) {
        // Q13 and A1: the same alert as a lock lost live, with the link back to the map.
        markLost(lostIds, 'gone');
      } else if (apiError.status === 400) {
        setServerErrors(new Map(apiError.errors.map((e) => [e.field, e.message])));
        setSubmitError('Revisa los datos marcados');
      } else {
        setSubmitError(apiError.message);
      }
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  /** The first reason a seat was lost is the one kept. */
  const markLost = (seatIds: string[], reason: LossReason) =>
    setLost((current) => {
      const added = seatIds.filter((id) => !current.has(id));
      if (added.length === 0) return current;
      const next = new Map(current);
      for (const id of added) next.set(id, reason);
      return next;
    });

  const isHeld = (eventFlightId: string, seatId: string) =>
    eventFlightId === flightId && held.some((seat) => seat.id === seatId);

  const handleSeatReleased = ({ flightId: changed, seatId, reason }: SeatReleasedPayload) => {
    if (!isHeld(changed, seatId)) return;
    markLost([seatId], reason === SeatReleaseReason.EXPIRED ? 'expired' : 'gone');
  };

  const handleSeatLocked = ({ flightId: changed, seatId, lockedBy }: SeatLockedPayload) => {
    if (state.kind !== 'ready' || !isHeld(changed, seatId)) return;
    if (lockedBy !== state.sessionHash) markLost([seatId], 'gone');
  };

  /**
   * K2: while this tab's own purchase is in flight (or done), its seats arrive here as
   * `seat.booked` before the answer does; that is not a loss.
   */
  const handleSeatBooked = ({ flightId: changed, seatIds }: SeatBookedPayload) => {
    if (submittingRef.current) return;
    markLost(
      seatIds.filter((seatId) => isHeld(changed, seatId)),
      'gone',
    );
  };

  const handleStatusChanged = ({ flightId: changed, status }: FlightStatusChangedPayload) => {
    if (changed !== flightId) return;
    setState((current) =>
      current.kind === 'ready' ? { ...current, map: { ...current.map, status } } : current,
    );
  };

  // Events missed while offline are recovered by reading the map again.
  const handleReconnect = () => {
    if (state.kind !== 'ready') return;
    const { sessionHash } = state;
    void getSeatMap(flightId)
      .then((map) => {
        const now = serverNow();
        const byId = new Map(map.seats.map((seat) => [seat.id, seat]));
        setState((current) => (current.kind === 'ready' ? { ...current, map } : current));
        markLost(
          held
            .filter((seat) => !isOwnLiveLock(byId.get(seat.id), sessionHash, now))
            .map((seat) => seat.id),
          'gone',
        );
      })
      .catch(() => undefined);
  };

  useSeatMapSocket(flightId, {
    onSeatLocked: handleSeatLocked,
    onSeatReleased: handleSeatReleased,
    onSeatBooked: handleSeatBooked,
    onStatusChanged: handleStatusChanged,
    onReconnect: handleReconnect,
  });

  // Spec §3: at 00:00 on the server clock the seat is lost, without waiting for the server event.
  const nextExpiry = held
    .filter((seat) => !lost.has(seat.id))
    .reduce<number | undefined>(
      (min, seat) => Math.min(min ?? Infinity, expiryOf(seat)),
      undefined,
    );
  useEffect(() => {
    if (nextExpiry === undefined) return;
    const delay = Math.min(MAX_TIMEOUT_MS, Math.max(0, nextExpiry - serverNow()));
    const timer = setTimeout(() => {
      const now = serverNow();
      markLost(
        held.filter((seat) => expiryOf(seat) <= now).map((seat) => seat.id),
        'expired',
      );
    }, delay);
    return () => clearTimeout(timer);
  }, [nextExpiry, held]);

  useEffect(() => {
    const previous = document.title;
    document.title = 'SkySworn — Pago';
    return () => {
      document.title = previous;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setState({ kind: 'loading' });
    Promise.all([getSeatMap(flightId, controller.signal), hashSessionId(sessionId)])
      .then(([map, sessionHash]) =>
        setState({ kind: 'ready', map, held: ownLiveLocks(map, sessionHash), sessionHash }),
      )
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ kind: 'error', error: toApiError(error) });
      });
    return () => controller.abort();
  }, [flightId, sessionId, attempt]);

  const empty = state.kind === 'ready' && held.length === 0;

  return (
    <div className="flex flex-col gap-6">
      {!empty && (
        <Link to={backToMap} className={`self-start text-sm ${TEXT_LINK_CLASS}`}>
          Volver al mapa de asientos
        </Link>
      )}

      {state.kind === 'loading' && (
        <>
          <p role="status" className="sr-only">
            Cargando tu compra…
          </p>
          <CheckoutSkeleton />
        </>
      )}

      {state.kind === 'error' && state.error.status === 404 && (
        <section className="rounded-sw-md bg-sw-white p-6 shadow-sw-card">
          <h1 className="text-2xl font-bold text-sw-red sm:text-3xl">Vuelo no encontrado</h1>
        </section>
      )}

      {state.kind === 'error' && state.error.status !== 404 && (
        <div role="alert" className={ALERT_CLASS}>
          <p className="font-semibold">{state.error.message}</p>
          <Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>
            Reintentar
          </Button>
        </div>
      )}

      {empty && (
        <section className="flex flex-col items-start gap-4 rounded-sw-md bg-sw-white p-6 shadow-sw-card">
          <h1 className="text-2xl font-bold text-sw-red sm:text-3xl">
            No tienes asientos reservados en este vuelo
          </h1>
          <Link to={backToMap} className={buttonClassName('secondary')}>
            Volver al mapa de asientos
          </Link>
        </section>
      )}

      {state.kind === 'ready' && !empty && (
        <ReadyCheckout
          map={state.map}
          held={held}
          lost={lost}
          backToMap={backToMap}
          drafts={drafts}
          contactEmail={contactEmail}
          payment={payment}
          serverErrors={serverErrors}
          submitting={submitting}
          submitError={submitError}
          onDraftChange={(seatId, draft) => {
            edited();
            setDrafts((current) => new Map(current).set(seatId, draft));
          }}
          onContactEmailChange={(value) => {
            edited();
            setContactEmail(value);
          }}
          onPaymentChange={(value) => {
            edited();
            setPayment(value);
          }}
          onPay={() => void pay()}
        />
      )}
    </div>
  );
}

interface ReadyCheckoutProps {
  map: FlightSeatMapDTO;
  held: SeatDTO[];
  lost: ReadonlyMap<string, LossReason>;
  backToMap: string;
  drafts: ReadonlyMap<string, PassengerDraft>;
  contactEmail: string;
  payment: PaymentInput;
  /** Field errors of the last 400, keyed by API path (`passengers.0.fullName`). */
  serverErrors: FieldErrors;
  submitting: boolean;
  submitError: string | undefined;
  onDraftChange: (seatId: string, draft: PassengerDraft) => void;
  onContactEmailChange: (contactEmail: string) => void;
  onPaymentChange: (payment: PaymentInput) => void;
  onPay: () => void;
}

function ReadyCheckout({
  map,
  held,
  lost,
  backToMap,
  drafts,
  contactEmail,
  payment,
  serverErrors,
  submitting,
  submitError,
  onDraftChange,
  onContactEmailChange,
  onPaymentChange,
  onPay,
}: ReadyCheckoutProps) {
  const passengersTitleId = useId();
  const formRef = useRef<HTMLDivElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  useStickyBottomClearance(summaryRef);
  // Bumped by the "Faltan N datos" hint: every error shows and the first invalid field takes focus.
  const [revealRequests, setRevealRequests] = useState(0);
  const now = new Date(serverNow());
  const cancelled = map.status === FlightStatus.CANCELLED;
  const lostSeats = held.filter((seat) => lost.has(seat.id));
  const totals = checkoutTotals(held, map.basePrice, drafts, map.extraBaggageFeeCop);
  const missingFields = missingFieldCount(held, drafts, contactEmail, payment, now);

  useEffect(() => {
    if (revealRequests === 0) return;
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [revealRequests]);
  // Spec §5: the countdown follows the lock that expires first.
  const nearestExpiry = held
    .map((seat) => seat.lockExpiresAt)
    .filter((expiresAt): expiresAt is string => expiresAt !== null)
    .sort((a, b) => Date.parse(a) - Date.parse(b))[0];

  return (
    <>
      <header className="flex flex-col gap-3">
        <div className="flex items-center gap-2.5">
          <BrandIcon name="passenger" className="h-7 w-7 text-sw-red" />
          <h1 className="text-2xl font-bold text-sw-red sm:text-3xl">Completa tu compra</h1>
        </div>
        <FlightSummary map={map} />
      </header>

      {cancelled && (
        <div role="alert" className={ALERT_CLASS}>
          <p className="font-semibold">
            Este vuelo fue cancelado. Ya no es posible completar la compra.
          </p>
          <Link to="/" className={buttonClassName('secondary')}>
            Volver a la búsqueda
          </Link>
        </div>
      )}

      {lostSeats.length > 0 && (
        <div role="alert" className={ALERT_CLASS}>
          <p className="font-semibold">{lossMessage(lostSeats, lost)}</p>
          <Link to={backToMap} className={buttonClassName('secondary')}>
            Volver al mapa de asientos
          </Link>
        </div>
      )}

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <div ref={formRef} className="flex w-full max-w-2xl flex-col gap-6">
          <section aria-labelledby={passengersTitleId} className="flex flex-col gap-4">
            <h2 id={passengersTitleId} className="font-heading text-xl font-bold text-sw-charcoal">
              Pasajeros
            </h2>
            {held.map((seat, index) => (
              <PassengerFormCard
                key={seat.id}
                seat={seat}
                basePrice={map.basePrice}
                extraBaggageFeeCop={map.extraBaggageFeeCop}
                passenger={drafts.get(seat.id) ?? EMPTY_PASSENGER}
                serverErrors={passengerFieldErrors(serverErrors, index)}
                revealErrors={revealRequests > 0}
                onChange={(draft) => onDraftChange(seat.id, draft)}
              />
            ))}
          </section>
          <PaymentForm
            contactEmail={contactEmail}
            payment={payment}
            now={now}
            serverErrors={paymentFieldErrors(serverErrors)}
            revealErrors={revealRequests > 0}
            onContactEmailChange={onContactEmailChange}
            onPaymentChange={onPaymentChange}
          />
        </div>
        {/* The one summary landmark: pinned to the viewport bottom on narrow screens, sidebar on desktop. */}
        <div
          ref={summaryRef}
          className="sticky bottom-0 z-30 w-full max-w-2xl bg-sw-ivory py-2 lg:bottom-auto lg:top-6 lg:w-80 lg:bg-transparent lg:py-0"
        >
          <CheckoutSummaryPanel
            totals={totals}
            expiresAt={nearestExpiry}
            payBlocked={cancelled || lostSeats.length > 0}
            missingFields={missingFields}
            submitting={submitting}
            submitError={submitError}
            onRevealMissing={() => setRevealRequests((n) => n + 1)}
            onPay={onPay}
          />
        </div>
      </div>
    </>
  );
}
