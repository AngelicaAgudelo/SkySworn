import { useEffect, useRef, useState } from 'react';
import type { FlightSearchQuery, FlightSearchResponseDTO } from '@skysworn/shared';
import { ApiError } from '../../services/api.client';
import { searchFlights } from '../../services/flights.service';
import { FlightCard } from './components/FlightCard';
import { SearchBar } from './components/SearchBar';
import { formatDayLabel } from './format';

type ViewState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'error'; error: ApiError }
  | { kind: 'success'; query: FlightSearchQuery; results: FlightSearchResponseDTO };

function toApiError(error: unknown): ApiError {
  return error instanceof ApiError ? error : new ApiError(0, 'Ocurrió un error inesperado');
}

/** Vista de búsqueda y resultados de vuelos (S1: solo ida). */
export function FlightsView() {
  const [state, setState] = useState<ViewState>({ kind: 'idle' });
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  const handleSearch = async (query: FlightSearchQuery) => {
    // Una búsqueda nueva cancela la anterior: nunca se pinta una respuesta vieja.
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
          <>
            <header className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-xl font-bold text-sw-charcoal">Vuelos de ida</h2>
              <p className="text-sm text-sw-muted">
                {state.query.origin} → {state.query.destination} ·{' '}
                {formatDayLabel(state.query.departureDate)}
              </p>
            </header>
            {state.results.outbound.length === 0 ? (
              <p className="rounded-sw-md bg-sw-white p-4 text-sw-muted shadow-sw-card">
                No encontramos vuelos para esta ruta y fecha.
              </p>
            ) : (
              <ul className="flex flex-col gap-3">
                {state.results.outbound.map((flight) => (
                  <li key={flight.id}>
                    <FlightCard flight={flight} />
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>
    </div>
  );
}
