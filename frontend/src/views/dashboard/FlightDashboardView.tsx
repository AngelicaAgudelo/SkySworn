import { useEffect, useMemo, useRef } from 'react';
import { Link, useParams } from 'react-router-dom';
import { SeatClass, type OccupancySummaryDTO } from '@skysworn/shared';
import { Button } from '../../components/ui/Button';
import { TEXT_LINK_CLASS } from '../../components/ui/buttonStyles';
import type { ApiError } from '../../services/api.client';
import { useHighlight } from '../../hooks/useHighlight';
import { SEAT_CLASS_LABELS } from '../seats/seatAppearance';
import { CabinBreakdownCard } from './components/CabinBreakdownCard';
import { ClosedFlightBanner } from './components/ClosedFlightBanner';
import type { ConnectionState } from './components/ConnectionIndicator';
import { DashboardHeader } from './components/DashboardHeader';
import { DashboardSkeleton } from './components/DashboardSkeleton';
import { LiveActivityFeed } from './components/LiveActivityFeed';
import { OccupancyKpiGrid, type KpiCard } from './components/OccupancyKpiGrid';
import { OccupancyLegend } from './components/OccupancyLegend';
import { occupancyOf } from './dashboardEvents';
import { useLiveOccupancy } from './useLiveOccupancy';

const CABINS = [SeatClass.BUSINESS, SeatClass.ECONOMY] as const;
const HIGHLIGHT_MS = 2000;

/** The value each KPI card shows: a card is highlighted when its value changes (Q16). */
const KPI_VALUES: Record<KpiCard, (s: OccupancySummaryDTO) => string> = {
  available: (s) => `${s.available}`,
  locked: (s) => `${s.locked}`,
  booked: (s) => `${s.booked}`,
  occupancy: (s) => `${s.occupancyRate}`,
  demand: (s) => `${s.activeDemandRate}`,
};

/** A malformed id names no flight either (R6). */
function isNotFound(error: ApiError): boolean {
  return error.status === 400 || error.status === 404;
}

export function FlightDashboardView() {
  const { flightId = '' } = useParams();

  useEffect(() => {
    const previous = document.title;
    document.title = 'SkySworn — Ocupación';
    return () => {
      document.title = previous;
    };
  }, []);

  // Another flight starts from scratch: its own socket, photo and feed.
  return <LiveDashboard key={flightId} flightId={flightId} />;
}

function LiveDashboard({ flightId }: { flightId: string }) {
  const { snapshot, feed, loadError, syncFailed, connected, retry } = useLiveOccupancy(flightId);
  const metrics = useMemo(() => (snapshot ? occupancyOf(snapshot) : null), [snapshot]);
  const { highlightedIds, highlight } = useHighlight(HIGHLIGHT_MS);

  const previous = useRef(metrics);
  useEffect(() => {
    const before = previous.current?.summary;
    previous.current = metrics;
    if (!before || !metrics) return;
    for (const [card, valueOf] of Object.entries(KPI_VALUES)) {
      if (valueOf(before) !== valueOf(metrics.summary)) highlight(card);
    }
  }, [metrics, highlight]);

  const connection: ConnectionState = !connected
    ? 'reconnecting'
    : syncFailed
      ? 'unsynced'
      : 'live';

  return (
    <div className="flex flex-col gap-6">
      <Link to="/" className={`self-start text-sm ${TEXT_LINK_CLASS}`}>
        Volver a vuelos
      </Link>

      {!snapshot && !loadError && (
        <>
          <p role="status" className="sr-only">
            Cargando ocupación…
          </p>
          <DashboardSkeleton />
        </>
      )}

      {!snapshot && loadError && isNotFound(loadError) && (
        <section className="rounded-sw-md bg-sw-white p-6 shadow-sw-card">
          <h1 className="text-2xl font-bold text-sw-red sm:text-3xl">Vuelo no encontrado</h1>
        </section>
      )}

      {!snapshot && loadError && !isNotFound(loadError) && (
        <ErrorNotice message={loadError.message} onRetry={retry} />
      )}

      {snapshot && metrics && (
        <>
          <DashboardHeader flight={snapshot.flight} connection={connection} />
          {syncFailed && (
            <ErrorNotice message="No se pudo sincronizar con el servidor" onRetry={retry} />
          )}
          <ClosedFlightBanner status={snapshot.flight.status} />
          <OccupancyKpiGrid summary={metrics.summary} highlighted={highlightedIds} />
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
                  counts={metrics.byCabin[cabin]}
                />
              ))}
            </div>
          </section>
          <LiveActivityFeed entries={feed} />
        </>
      )}
    </div>
  );
}

function ErrorNotice({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-sw-md border border-sw-red bg-sw-white p-4 text-sw-red"
    >
      <p className="font-semibold">{message}</p>
      <Button variant="secondary" onClick={onRetry}>
        Reintentar
      </Button>
    </div>
  );
}
