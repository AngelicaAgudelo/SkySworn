import searchFlightsIcon from '@brand/icons/search-flights.png';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  DEFAULT_PASSENGERS,
  type FlightAvailabilityChangedPayload,
  type FlightDTO,
  type FlightSearchQuery,
  type FlightSearchResponseDTO,
  type FlightStatusChangedPayload,
} from '@skysworn/shared';
import { STATUS_LABELS } from '../../components/ui/statusLabels';
import { Toast, type ToastMessage } from '../../components/ui/Toast';
import { isStatusSimulatorEnabled } from '../../config';
import { useFlightSocket } from '../../hooks/useFlightSocket';
import { useHighlight } from '../../hooks/useHighlight';
import { ApiError } from '../../services/api.client';
import { searchFlights } from '../../services/flights.service';
import { FlightResultsSection } from './components/FlightResultsSection';
import { SearchBar } from './components/SearchBar';
import { StatusSimulator } from './components/StatusSimulator';
import {
  applyAvailabilityChange,
  applyStatusChange,
  findFlight,
  replaceFlight,
  withRoomFor,
} from './results';

type ViewState =
  | { kind: 'idle' }
  | { kind: 'loading'; query: FlightSearchQuery }
  | { kind: 'error'; error: ApiError }
  | { kind: 'success'; query: FlightSearchQuery; results: FlightSearchResponseDTO };

const HIGHLIGHT_MS = 2000;

function toApiError(error: unknown): ApiError {
  return error instanceof ApiError ? error : new ApiError(0, 'Ocurrió un error inesperado');
}

export function FlightsView() {
  const [state, setState] = useState<ViewState>({ kind: 'idle' });
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const lastQueryRef = useRef<FlightSearchQuery | null>(null);
  const stateRef = useRef(state);
  const toastIdRef = useRef(0);
  const { highlightedIds, highlight } = useHighlight(HIGHLIGHT_MS);
  const navigate = useNavigate();

  useEffect(() => () => controllerRef.current?.abort(), []);
  useEffect(() => {
    stateRef.current = state;
  });

  const showToast = (message: string) => {
    toastIdRef.current += 1;
    setToast({ id: toastIdRef.current, message });
  };
  const dismissToast = useCallback(() => setToast(null), []);

  // The stepper re-runs the search on screen, so its count always matches the stepper.
  const handleSelect = (flight: FlightDTO) => {
    const current = stateRef.current;
    if (current.kind !== 'success') return;
    const passengers = current.query.passengers ?? DEFAULT_PASSENGERS;
    navigate(`/flights/${encodeURIComponent(flight.id)}/seats?passengers=${passengers}`);
  };

  const handleFlightUpdated = (flight: FlightDTO) =>
    setState((current) =>
      current.kind === 'success'
        ? { ...current, results: replaceFlight(current.results, flight) }
        : current,
    );

  /** A silent run keeps the current screen while waiting and when it fails. */
  const runSearch = async (query: FlightSearchQuery, { silent }: { silent: boolean }) => {
    // A new search aborts the previous one so a stale response is never rendered.
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    lastQueryRef.current = query;
    if (!silent) setState({ kind: 'loading', query });
    try {
      const results = await searchFlights(query, controller.signal);
      if (!controller.signal.aborted) setState({ kind: 'success', query, results });
    } catch (error) {
      if (controller.signal.aborted || silent) return;
      setState({ kind: 'error', error: toApiError(error) });
    }
  };

  const handleSearch = (query: FlightSearchQuery) => runSearch(query, { silent: false });

  // Not silent: the cards on screen were filtered with the previous count and must not stay
  // selectable, nor survive a failed re-run, under the new one.
  const handlePassengersChange = (query: FlightSearchQuery | null) => {
    const { kind } = stateRef.current;
    if (kind !== 'loading' && kind !== 'success') return;
    if (query) {
      void runSearch(query, { silent: false });
      return;
    }
    controllerRef.current?.abort();
    lastQueryRef.current = null;
    setState({ kind: 'idle' });
  };

  const handleStatusChanged = (payload: FlightStatusChangedPayload) => {
    const current = stateRef.current;
    if (current.kind !== 'success') return;
    const flight = findFlight(current.results, payload.flightId);
    if (!flight) return;
    setState((latest) =>
      latest.kind === 'success'
        ? { ...latest, results: applyStatusChange(latest.results, payload) }
        : latest,
    );
    highlight(flight.id);
    showToast(`Vuelo ${flight.flightNumber} ahora está ${STATUS_LABELS[payload.status]}`);
  };

  const handleAvailabilityChanged = (payload: FlightAvailabilityChangedPayload) => {
    const current = stateRef.current;
    if (current.kind !== 'success') return;
    if (applyAvailabilityChange(current.results, payload) === current.results) return;
    setState((latest) =>
      latest.kind === 'success'
        ? { ...latest, results: applyAvailabilityChange(latest.results, payload) }
        : latest,
    );
    highlight(payload.flightId);
  };

  // Events missed while offline are recovered by asking the API again with the same filters.
  const handleReconnect = () => {
    const query = lastQueryRef.current;
    const { kind } = stateRef.current;
    if (!query || kind === 'loading') return;
    void runSearch(query, { silent: kind === 'success' });
  };

  useFlightSocket({
    onStatusChanged: handleStatusChanged,
    onAvailabilityChanged: handleAvailabilityChanged,
    onReconnect: handleReconnect,
  });

  const shown =
    state.kind === 'success'
      ? withRoomFor(state.results, state.query.passengers ?? DEFAULT_PASSENGERS)
      : null;

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="search-title" className="flex flex-col gap-3">
        <h1
          id="search-title"
          className="flex items-center gap-3 text-2xl font-bold text-sw-red sm:text-3xl"
        >
          <img src={searchFlightsIcon} alt="" className="h-12 w-12 shrink-0 object-contain" />
          Tu próximo destino, más cerca.
        </h1>
        <SearchBar
          onSearch={handleSearch}
          onPassengersChange={handlePassengersChange}
          loading={state.kind === 'loading'}
        />
      </section>

      <section aria-live="polite" className="flex flex-col gap-3">
        {state.kind === 'idle' && (
          <p className="text-sw-muted">
            Elige origen, destino y fecha para ver los vuelos disponibles.
          </p>
        )}

        {state.kind === 'loading' && (
          <p role="status" className="sr-only">
            Buscando vuelos…
          </p>
        )}

        {state.kind === 'error' && (
          <div
            role="alert"
            className="rounded-sw-md border border-sw-red bg-sw-white p-4 text-sw-red"
          >
            <p className="font-semibold">{state.error.message}</p>
            {state.error.errors.length > 0 && (
              <ul className="mt-2 list-disc pl-5 text-sm">
                {state.error.errors.map((e) => (
                  <li key={`${e.field}-${e.message}`}>{e.message}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {(state.kind === 'loading' || state.kind === 'success') && (
          <div className="flex flex-col gap-8">
            {state.kind === 'success' &&
              isStatusSimulatorEnabled() &&
              shown &&
              shown.outbound.length + shown.inbound.length > 0 && (
                <StatusSimulator
                  flights={[...shown.outbound, ...shown.inbound]}
                  onUpdated={handleFlightUpdated}
                />
              )}
            <FlightResultsSection
              title="Vuelos de ida"
              origin={state.query.origin}
              destination={state.query.destination}
              day={state.query.departureDate}
              flights={shown?.outbound ?? null}
              emptyMessage="No encontramos vuelos para esta ruta y fecha."
              emptySuggestion="Prueba otra fecha o intenta invertir la ruta."
              onSelect={handleSelect}
              highlightedIds={highlightedIds}
            />
            {state.query.returnDate && (
              <FlightResultsSection
                title="Vuelos de vuelta"
                origin={state.query.destination}
                destination={state.query.origin}
                day={state.query.returnDate}
                flights={shown?.inbound ?? null}
                emptyMessage="No encontramos vuelos de regreso para esta fecha."
                emptySuggestion="Prueba otra fecha de regreso."
                onSelect={handleSelect}
                highlightedIds={highlightedIds}
              />
            )}
          </div>
        )}
      </section>
      <Toast toast={toast} onDismiss={dismissToast} />
    </div>
  );
}
