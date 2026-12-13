import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { DEFAULT_PASSENGERS, parsePassengers, type FlightSeatMapDTO } from '@skysworn/shared';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { ApiError } from '../../services/api.client';
import { getSeatMap } from '../../services/seats.service';
import { formatDepartureDay, formatPrice, formatTime } from '../flights/format';
import { AircraftSeatGrid } from './components/AircraftSeatGrid';
import { SeatLegend } from './components/SeatLegend';
import { SeatMapSkeleton } from './components/SeatMapSkeleton';

type ViewState =
  | { kind: 'loading' }
  | { kind: 'error'; error: ApiError }
  | { kind: 'success'; map: FlightSeatMapDTO };

function toApiError(error: unknown): ApiError {
  return error instanceof ApiError ? error : new ApiError(0, 'Ocurrió un error inesperado');
}

function FlightSummary({ map }: { map: FlightSeatMapDTO }) {
  return (
    <p
      data-testid="flight-summary"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-sw-muted"
    >
      <StatusBadge status={map.status} />
      <span className="font-semibold text-sw-charcoal">{map.flightNumber}</span>
      <span className="font-semibold text-sw-charcoal">
        {map.origin} → {map.destination}
      </span>
      <span>
        {formatDepartureDay(map.departureTime)} · {formatTime(map.departureTime)} (hora Colombia)
      </span>
      <span>
        Tarifa base{' '}
        <span className="font-heading font-bold text-sw-red">{formatPrice(map.basePrice)}</span>
      </span>
    </p>
  );
}

export function SeatMapView() {
  const { flightId = '' } = useParams();
  const [searchParams] = useSearchParams();
  // A8: an out-of-range or malformed count falls back to 1 instead of failing.
  const passengers = parsePassengers(searchParams.get('passengers')) ?? DEFAULT_PASSENGERS;
  const [state, setState] = useState<ViewState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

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
      <Link
        to="/"
        className="self-start rounded-sw-sm font-heading text-sm font-semibold text-sw-charcoal underline decoration-sw-coral decoration-2 underline-offset-4 hover:decoration-sw-red"
      >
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
            <h1 className="text-2xl font-bold text-sw-red sm:text-3xl">Elige tus asientos</h1>
            <FlightSummary map={state.map} />
            <p data-testid="selection-progress" className="text-sm text-sw-charcoal">
              Asientos seleccionados:{' '}
              <span className="font-heading font-bold tabular-nums">0 de {passengers}</span>
            </p>
          </header>
          <section
            aria-label="Mapa de la cabina"
            className="flex w-full max-w-lg flex-col gap-6 rounded-sw-lg border border-sw-border bg-sw-white p-4 shadow-sw-card sm:p-6"
          >
            <SeatLegend />
            <AircraftSeatGrid seats={state.map.seats} />
          </section>
        </>
      )}
    </div>
  );
}
