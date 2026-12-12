import { useCallback, useEffect, useRef, useState } from 'react';
import type { FlightDTO, FlightSearchQuery, FlightSearchResponseDTO } from '@skysworn/shared';
import { Toast, type ToastMessage } from '../../components/ui/Toast';
import { isStatusSimulatorEnabled } from '../../config';
import { ApiError } from '../../services/api.client';
import { searchFlights } from '../../services/flights.service';
import { FlightResultsSection } from './components/FlightResultsSection';
import { SearchBar } from './components/SearchBar';
import { StatusSimulator } from './components/StatusSimulator';
import { replaceFlight } from './results';

type ViewState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'error'; error: ApiError }
  | { kind: 'success'; query: FlightSearchQuery; results: FlightSearchResponseDTO };

function toApiError(error: unknown): ApiError {
  return error instanceof ApiError ? error : new ApiError(0, 'Ocurrió un error inesperado');
}

export function FlightsView() {
  const [state, setState] = useState<ViewState>({ kind: 'idle' });
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const toastIdRef = useRef(0);

  useEffect(() => () => controllerRef.current?.abort(), []);

  const showToast = (message: string) => {
    toastIdRef.current += 1;
    setToast({ id: toastIdRef.current, message });
  };
  const dismissToast = useCallback(() => setToast(null), []);

  // Seat selection arrives with Objective 2 (A7).
  const handleSelect = () => showToast('Selección de asientos disponible próximamente');

  const handleFlightUpdated = (flight: FlightDTO) =>
    setState((current) =>
      current.kind === 'success'
        ? { ...current, results: replaceFlight(current.results, flight) }
        : current,
    );

  const handleSearch = async (query: FlightSearchQuery) => {
    // A new search aborts the previous one so a stale response is never rendered.
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setState({ kind: 'loading' });
    try {
      const results = await searchFlights(query, controller.signal);
      if (!controller.signal.aborted) setState({ kind: 'success', query, results });
    } catch (error) {
      if (!controller.signal.aborted) setState({ kind: 'error', error: toApiError(error) });
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="search-title" className="flex flex-col gap-3">
        <h1 id="search-title" className="text-2xl font-bold text-sw-red sm:text-3xl">
          Tu próximo destino, más cerca.
        </h1>
        <SearchBar onSearch={handleSearch} loading={state.kind === 'loading'} />
      </section>

      <section aria-live="polite" className="flex flex-col gap-3">
        {state.kind === 'idle' && (
          <p className="text-sw-muted">
            Elige origen, destino y fecha para ver los vuelos disponibles.
          </p>
        )}

        {state.kind === 'loading' && (
          <p role="status" className="text-sw-muted">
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

        {state.kind === 'success' && (
          <div className="flex flex-col gap-8">
            {isStatusSimulatorEnabled() &&
              state.results.outbound.length + state.results.inbound.length > 0 && (
                <StatusSimulator
                  flights={[...state.results.outbound, ...state.results.inbound]}
                  onUpdated={handleFlightUpdated}
                />
              )}
            <FlightResultsSection
              title="Vuelos de ida"
              origin={state.query.origin}
              destination={state.query.destination}
              day={state.query.departureDate}
              flights={state.results.outbound}
              emptyMessage="No encontramos vuelos para esta ruta y fecha."
              onSelect={handleSelect}
            />
            {state.query.returnDate && (
              <FlightResultsSection
                title="Vuelos de vuelta"
                origin={state.query.destination}
                destination={state.query.origin}
                day={state.query.returnDate}
                flights={state.results.inbound}
                emptyMessage="No encontramos vuelos de regreso para esta fecha."
                onSelect={handleSelect}
              />
            )}
          </div>
        )}
      </section>
      <Toast toast={toast} onDismiss={dismissToast} />
    </div>
  );
}
