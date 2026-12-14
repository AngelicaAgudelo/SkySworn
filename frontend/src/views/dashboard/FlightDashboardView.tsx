import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { SeatClass, type FlightOccupancyMetricsDTO } from '@skysworn/shared';
import { Button } from '../../components/ui/Button';
import { TEXT_LINK_CLASS } from '../../components/ui/buttonStyles';
import { toApiError, type ApiError } from '../../services/api.client';
import { getFlightMetrics } from '../../services/flights.service';
import { SEAT_CLASS_LABELS } from '../seats/seatAppearance';
import { CabinBreakdownCard } from './components/CabinBreakdownCard';
import { ClosedFlightBanner } from './components/ClosedFlightBanner';
import { DashboardHeader } from './components/DashboardHeader';
import { DashboardSkeleton } from './components/DashboardSkeleton';
import { OccupancyKpiGrid } from './components/OccupancyKpiGrid';
import { OccupancyLegend } from './components/OccupancyLegend';

type ViewState =
  | { kind: 'loading' }
  | { kind: 'success'; metrics: FlightOccupancyMetricsDTO }
  | { kind: 'error'; error: ApiError };

const CABINS = [SeatClass.BUSINESS, SeatClass.ECONOMY] as const;

/** A malformed id names no flight either (R6). */
function isNotFound(error: ApiError): boolean {
  return error.status === 400 || error.status === 404;
}

export function FlightDashboardView() {
  const { flightId = '' } = useParams();
  const [state, setState] = useState<ViewState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const previous = document.title;
    document.title = 'SkySworn — Ocupación';
    return () => {
      document.title = previous;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setState({ kind: 'loading' });
    getFlightMetrics(flightId, controller.signal)
      .then((metrics) => setState({ kind: 'success', metrics }))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ kind: 'error', error: toApiError(error) });
      });
    return () => controller.abort();
  }, [flightId, attempt]);

  return (
    <div className="flex flex-col gap-6">
      <Link to="/" className={`self-start text-sm ${TEXT_LINK_CLASS}`}>
        Volver a vuelos
      </Link>

      {state.kind === 'loading' && (
        <>
          <p role="status" className="sr-only">
            Cargando ocupación…
          </p>
          <DashboardSkeleton />
        </>
      )}

      {state.kind === 'error' && isNotFound(state.error) && (
        <section className="rounded-sw-md bg-sw-white p-6 shadow-sw-card">
          <h1 className="text-2xl font-bold text-sw-red sm:text-3xl">Vuelo no encontrado</h1>
        </section>
      )}

      {state.kind === 'error' && !isNotFound(state.error) && (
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
          <DashboardHeader flight={state.metrics.flight} />
          <ClosedFlightBanner status={state.metrics.flight.status} />
          <OccupancyKpiGrid summary={state.metrics.summary} />
          <section aria-labelledby="cabin-breakdown-heading" className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <h2 id="cabin-breakdown-heading" className="text-xl font-bold text-sw-charcoal">
                Desglose por cabina
              </h2>
              <OccupancyLegend />
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {CABINS.map((cabin) => (
                <CabinBreakdownCard
                  key={cabin}
                  name={SEAT_CLASS_LABELS[cabin]}
                  counts={state.metrics.byCabin[cabin]}
                />
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
