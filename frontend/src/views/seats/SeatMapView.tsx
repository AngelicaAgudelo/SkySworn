import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  DEFAULT_PASSENGERS,
  FlightStatus,
  parsePassengers,
  SeatReleaseReason,
  SeatStatus,
  type FlightSeatMapDTO,
  type FlightStatusChangedPayload,
  type SeatBookedPayload,
  type SeatDTO,
  type SeatLockedPayload,
  type SeatReleasedPayload,
} from '@skysworn/shared';
import { BrandIcon } from '../../components/ui/BrandIcon';
import { Button } from '../../components/ui/Button';
import { buttonClassName, TEXT_LINK_CLASS } from '../../components/ui/buttonStyles';
import { Toast, type ToastMessage } from '../../components/ui/Toast';
import { useHighlight } from '../../hooks/useHighlight';
import { useStickyBottomClearance } from '../../hooks/useStickyBottomClearance';
import { useSeatMapSocket } from '../../hooks/useSeatMapSocket';
import { useSessionId } from '../../hooks/useSessionId';
import { checkoutPath, dashboardPath } from '../../routes';
import { ApiError, toApiError } from '../../services/api.client';
import { getSeatMap, lockSeat, releaseSeat } from '../../services/seats.service';
import { serverNow } from '../../services/serverClock';
import { AircraftSeatGrid } from './components/AircraftSeatGrid';
import { FlightSummary } from './components/FlightSummary';
import { LockSummaryPanel } from './components/LockSummaryPanel';
import { SeatLegend } from './components/SeatLegend';
import { SeatMapSkeleton } from './components/SeatMapSkeleton';
import { expiryMessage, formatSeatList } from './lockMessages';
import { seatAppearance } from './seatAppearance';
import { applySeatBooked, applySeatLocked, applySeatReleased, findSeat } from './seatEvents';

type ViewState =
  | { kind: 'loading' }
  | { kind: 'error'; error: ApiError }
  | { kind: 'success'; map: FlightSeatMapDTO };

type PendingAction = 'lock' | 'release';

const HIGHLIGHT_MS = 2000;
/** Largest delay accepted by 32-bit timers (2^31 - 1 ms, ~24.8 days). */
const MAX_TIMEOUT_MS = 2_147_483_647;

/** 403 or 404 on a release: the lock expired or changed hands, so the seat is not ours. */
function lockIsGone(error: ApiError): boolean {
  return error.status === 403 || error.status === 404;
}

function releasedSeat(seat: SeatDTO): SeatDTO {
  return { ...seat, status: SeatStatus.AVAILABLE, lockedBy: null, lockExpiresAt: null };
}

function releaseFailureMessage(seatNumbers: string[]): string {
  return seatNumbers.length === 1
    ? `No pudimos liberar el asiento ${seatNumbers[0]}`
    : `No pudimos liberar los asientos ${formatSeatList(seatNumbers)}`;
}

function lockExpiry(seat: SeatDTO): number | undefined {
  return seat.status === SeatStatus.LOCKED && seat.lockExpiresAt
    ? Date.parse(seat.lockExpiresAt)
    : undefined;
}

/** The first lock to expire on the map, in ms on the server clock. */
function nextLockExpiry(map: FlightSeatMapDTO): number | undefined {
  const expiries = map.seats.flatMap((seat) => lockExpiry(seat) ?? []);
  return expiries.length > 0 ? Math.min(...expiries) : undefined;
}

/** Flights nobody can pick seats on any more, and why. */
const CLOSED_FLIGHT_NOTICES: Partial<Record<FlightStatus, string>> = {
  [FlightStatus.CANCELLED]: 'Este vuelo fue cancelado. Ya no es posible elegir asientos.',
  [FlightStatus.SOLD_OUT]: 'Este vuelo está agotado. Ya no quedan asientos disponibles.',
};

export function SeatMapView() {
  const { flightId = '' } = useParams();
  const [searchParams] = useSearchParams();
  // A8: an out-of-range or malformed count falls back to 1 instead of failing.
  const passengers = parsePassengers(searchParams.get('passengers')) ?? DEFAULT_PASSENGERS;
  const [state, setState] = useState<ViewState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const { sessionId, sessionHash } = useSessionId();
  const [pending, setPendingMap] = useState<ReadonlyMap<string, PendingAction>>(new Map());
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastIdRef = useRef(0);
  const summaryRef = useRef<HTMLDivElement>(null);
  useStickyBottomClearance(summaryRef, state.kind === 'success');
  const stateRef = useRef(state);
  const expireLocksRef = useRef(() => {});
  const { highlightedIds, highlight } = useHighlight(HIGHLIGHT_MS);
  const navigate = useNavigate();

  useEffect(() => {
    stateRef.current = state;
    expireLocksRef.current = expireLocks;
  });

  const showToast = (message: string) => {
    toastIdRef.current += 1;
    setToast({ id: toastIdRef.current, message });
  };
  const dismissToast = useCallback(() => setToast(null), []);

  const status = state.kind === 'success' ? state.map.status : undefined;
  const cancelled = status === FlightStatus.CANCELLED;
  const closedNotice = status ? CLOSED_FLIGHT_NOTICES[status] : undefined;
  const pendingSeatIds: ReadonlySet<string> = new Set(pending.keys());
  const pendingLocks = [...pending.values()].filter((action) => action === 'lock').length;
  const mySeats =
    state.kind === 'success'
      ? state.map.seats.filter((seat) => seatAppearance(seat, sessionHash) === 'mine')
      : [];

  const replaceSeats = (updated: SeatDTO[]) => {
    const byId = new Map(updated.map((seat) => [seat.id, seat]));
    setState((current) =>
      current.kind === 'success'
        ? {
            kind: 'success',
            map: {
              ...current.map,
              seats: current.map.seats.map((seat) => byId.get(seat.id) ?? seat),
            },
          }
        : current,
    );
  };

  const setPending = (seatIds: string[], action: PendingAction | null) =>
    setPendingMap((current) => {
      const next = new Map(current);
      for (const seatId of seatIds) {
        if (action) next.set(seatId, action);
        else next.delete(seatId);
      }
      return next;
    });

  // Refreshes a stale map in place, without the loading skeleton.
  const refreshMap = () =>
    getSeatMap(flightId)
      .then((map) => setState({ kind: 'success', map }))
      .catch(() => undefined);

  const lockAvailableSeat = async (seat: SeatDTO) => {
    // The server enforces the cap too; this only avoids a request that can only fail.
    if (mySeats.length + pendingLocks >= passengers) {
      showToast('Ya elegiste todos tus asientos');
      return;
    }

    setPending([seat.id], 'lock');
    try {
      replaceSeats([await lockSeat(flightId, seat.id, { sessionId, maxSeats: passengers })]);
    } catch (error) {
      const apiError = toApiError(error);
      showToast(apiError.message);
      // A 409 means the map is stale (another holder, a booking or a status change).
      if (apiError.status === 409) await refreshMap();
    } finally {
      setPending([seat.id], null);
    }
  };

  /** Q5: one DELETE per seat, in parallel; a seat whose release fails stays ours. */
  const releaseSeats = async (seats: SeatDTO[]) => {
    const targets = seats.filter((seat) => !pending.has(seat.id));
    if (targets.length === 0) return;
    const ids = targets.map((seat) => seat.id);

    setPending(ids, 'release');
    const results = await Promise.allSettled(
      targets.map((seat) => releaseSeat(flightId, seat.id, sessionId)),
    );
    const failures = results.flatMap((result, i) =>
      result.status === 'rejected' ? [{ seat: targets[i], error: toApiError(result.reason) }] : [],
    );
    replaceSeats(targets.filter((_, i) => results[i].status === 'fulfilled').map(releasedSeat));

    if (targets.length === 1 && failures.length === 1) {
      showToast(failures[0].error.message);
    } else {
      // Seats whose lock is gone are no longer ours either: only the ones we still hold count.
      const kept = failures.filter((f) => !lockIsGone(f.error)).map((f) => f.seat.seatNumber);
      if (kept.length > 0) showToast(releaseFailureMessage(kept));
    }
    if (failures.some((f) => lockIsGone(f.error))) await refreshMap();
    setPending(ids, null);
  };

  const onSeatClick = (seat: SeatDTO) => {
    if (cancelled || pending.has(seat.id)) return;
    const appearance = seatAppearance(seat, sessionHash);
    if (appearance === 'mine') void releaseSeats([seat]);
    else if (appearance === 'available') void lockAvailableSeat(seat);
  };

  const updateMap = (update: (map: FlightSeatMapDTO) => FlightSeatMapDTO) =>
    setState((current) =>
      current.kind === 'success' ? { kind: 'success', map: update(current.map) } : current,
    );

  /** The current map, or `undefined` while loading or when the event is about another flight. */
  const liveMap = (eventFlightId: string) => {
    const current = stateRef.current;
    return current.kind === 'success' && eventFlightId === flightId ? current.map : undefined;
  };

  // Only changes made by someone else get the transition: own changes are already on screen.
  const handleSeatLocked = (payload: SeatLockedPayload) => {
    const map = liveMap(payload.flightId);
    if (!map || applySeatLocked(map, payload) === map) return;
    updateMap((latest) => applySeatLocked(latest, payload));
    if (payload.lockedBy !== sessionHash) highlight(payload.seatId);
  };

  const handleSeatReleased = (payload: SeatReleasedPayload) => {
    const map = liveMap(payload.flightId);
    const seat = map && findSeat(map, payload.seatId);
    if (!map || !seat || applySeatReleased(map, payload) === map) return;
    updateMap((latest) => applySeatReleased(latest, payload));
    if (seat.lockedBy !== sessionHash) {
      highlight(payload.seatId);
      return;
    }
    // The worker can beat the local 00:00 timer: the person must hear about it either way.
    if (payload.reason === SeatReleaseReason.EXPIRED) showToast(expiryMessage([seat.seatNumber]));
  };

  /** Every purchased seat gets the transition, own ones too: they were bought somewhere else. */
  const handleSeatBooked = (payload: SeatBookedPayload) => {
    const map = liveMap(payload.flightId);
    if (!map) return;
    const changed = payload.seatIds.filter((id) => {
      const seat = findSeat(map, id);
      return seat !== undefined && seat.status !== SeatStatus.BOOKED;
    });
    if (changed.length === 0) return;
    updateMap((latest) => applySeatBooked(latest, payload));
    changed.forEach((id) => highlight(id));
  };

  const handleStatusChanged = ({ flightId: changed, status }: FlightStatusChangedPayload) => {
    if (!liveMap(changed)) return;
    updateMap((latest) => ({ ...latest, status }));
  };

  /**
   * Q10: a lock ends when its expiry passes on the server clock, without waiting for the
   * worker. Whichever of this timer and `seat.released` (EXPIRED) comes second changes nothing.
   */
  const expireLocks = () => {
    const current = stateRef.current;
    if (current.kind !== 'success') return;
    const now = serverNow();
    const expired = current.map.seats.filter((seat) => (lockExpiry(seat) ?? Infinity) <= now);
    if (expired.length === 0) return;

    replaceSeats(expired.map(releasedSeat));
    const own = expired.filter((seat) => seat.lockedBy === sessionHash);
    expired.filter((seat) => !own.includes(seat)).forEach((seat) => highlight(seat.id));
    if (own.length > 0) showToast(expiryMessage(own.map((seat) => seat.seatNumber)));
  };

  const nextExpiry = state.kind === 'success' ? nextLockExpiry(state.map) : undefined;
  useEffect(() => {
    if (nextExpiry === undefined) return;
    const delay = Math.min(MAX_TIMEOUT_MS, Math.max(0, nextExpiry - serverNow()));
    const timer = setTimeout(() => expireLocksRef.current(), delay);
    return () => clearTimeout(timer);
  }, [nextExpiry]);

  // Events missed while offline are recovered by reading the whole map again.
  const handleReconnect = () => {
    if (stateRef.current.kind === 'success') void refreshMap();
  };

  useSeatMapSocket(flightId, {
    onSeatLocked: handleSeatLocked,
    onSeatReleased: handleSeatReleased,
    onSeatBooked: handleSeatBooked,
    onStatusChanged: handleStatusChanged,
    onReconnect: handleReconnect,
  });

  useEffect(() => {
    const previous = document.title;
    document.title = 'SkySworn — Asientos';
    return () => {
      document.title = previous;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setState({ kind: 'loading' });
    getSeatMap(flightId, controller.signal)
      .then((map) => setState({ kind: 'success', map }))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ kind: 'error', error: toApiError(error) });
      });
    return () => controller.abort();
  }, [flightId, attempt]);

  return (
    <div className="flex flex-col gap-6">
      <Link to="/" className={`self-start text-sm ${TEXT_LINK_CLASS}`}>
        Volver a la búsqueda
      </Link>

      {state.kind === 'loading' && (
        <>
          <p role="status" className="sr-only">
            Cargando asientos…
          </p>
          <SeatMapSkeleton />
        </>
      )}

      {state.kind === 'error' && state.error.status === 404 && (
        <section className="rounded-sw-md bg-sw-white p-6 shadow-sw-card">
          <h1 className="text-2xl font-bold text-sw-red sm:text-3xl">Vuelo no encontrado</h1>
        </section>
      )}

      {state.kind === 'error' && state.error.status !== 404 && (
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

      {state.kind === 'success' && (
        <>
          <header className="flex flex-col gap-2">
            <div className="flex items-center gap-2.5">
              <BrandIcon name="seat" className="h-7 w-7 text-sw-red" />
              <h1 className="text-2xl font-bold text-sw-red sm:text-3xl">Elige tus asientos</h1>
            </div>
            <FlightSummary map={state.map} />
            <Link to={dashboardPath(flightId)} className={`self-start text-sm ${TEXT_LINK_CLASS}`}>
              Ver ocupación en vivo
            </Link>
          </header>
          {closedNotice && (
            // As wide as the cabin and the panel below it: max-w-lg, gap-6 and w-80 side by side.
            <div
              role="alert"
              className="flex w-full max-w-lg flex-wrap items-center justify-between gap-3 rounded-sw-md border border-sw-red bg-sw-white p-4 text-sw-red lg:max-w-[53.5rem]"
            >
              <p className="font-semibold">{closedNotice}</p>
              <Link to="/" className={buttonClassName('secondary')}>
                Volver a la búsqueda
              </Link>
            </div>
          )}
          <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
            <section
              aria-label="Mapa de la cabina"
              className={`flex w-full max-w-lg flex-col gap-6 rounded-sw-lg border border-sw-border bg-sw-white p-4 shadow-sw-card transition-opacity sm:p-6 ${cancelled ? 'opacity-60' : ''}`}
            >
              <SeatLegend />
              <AircraftSeatGrid
                seats={state.map.seats}
                myLockHash={sessionHash}
                pendingSeatIds={pendingSeatIds}
                highlightedSeatIds={highlightedIds}
                disabled={cancelled}
                onSelect={onSeatClick}
              />
            </section>
            {/* Single summary landmark: sticky at the viewport bottom on narrow screens, sidebar on desktop (D1). */}
            <div
              ref={summaryRef}
              className="sticky bottom-0 z-30 w-full max-w-lg bg-sw-ivory py-2 lg:bottom-auto lg:top-6 lg:w-80 lg:bg-transparent lg:p-0"
            >
              <LockSummaryPanel
                seats={mySeats}
                passengers={passengers}
                basePrice={state.map.basePrice}
                pendingSeatIds={pendingSeatIds}
                disabled={cancelled}
                onRelease={(seat) => void releaseSeats([seat])}
                onReleaseAll={() => void releaseSeats(mySeats)}
                onContinue={() => navigate(checkoutPath(flightId, passengers))}
              />
            </div>
          </div>
        </>
      )}
      <Toast toast={toast} onDismiss={dismissToast} placement="above-sticky" />
    </div>
  );
}
