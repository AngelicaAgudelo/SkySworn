import { useState, type FormEvent } from 'react';
import { FlightStatus, type FlightDTO } from '@skysworn/shared';
import { Button } from '../../../components/ui/Button';
import { Select } from '../../../components/ui/Select';
import { STATUS_LABELS } from '../../../components/ui/statusLabels';
import { ApiError } from '../../../services/api.client';
import { updateFlightStatus } from '../../../services/flights.service';
import { formatTime } from '../format';

const STATUS_OPTIONS = Object.values(FlightStatus).map((status) => ({
  value: status,
  label: STATUS_LABELS[status],
}));

function isFlightStatus(value: string): value is FlightStatus {
  return (Object.values(FlightStatus) as string[]).includes(value);
}

export interface StatusSimulatorProps {
  flights: FlightDTO[];
  onUpdated: (flight: FlightDTO) => void;
}

export function StatusSimulator({ flights, onUpdated }: StatusSimulatorProps) {
  const [selectedId, setSelectedId] = useState('');
  const [status, setStatus] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const flightId = flights.some((f) => f.id === selectedId) ? selectedId : '';
  const flightOptions = flights.map((f) => ({
    value: f.id,
    label: `${f.flightNumber} · ${f.origin} → ${f.destination} · ${formatTime(f.departureTime)}`,
  }));

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!flightId || !isFlightStatus(status)) return;
    setPending(true);
    setError(null);
    try {
      onUpdated(await updateFlightStatus(flightId, status));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Ocurrió un error inesperado');
    } finally {
      setPending(false);
    }
  };

  return (
    <details className="rounded-sw-md border border-sw-border bg-sw-white shadow-sw-card">
      <summary className="cursor-pointer select-none px-4 py-3 font-heading text-sm font-semibold text-sw-charcoal">
        Simulador de estado
      </summary>
      <form
        onSubmit={handleSubmit}
        className="grid gap-3 px-4 pb-4 sm:grid-cols-[2fr_1fr_auto] sm:items-end"
      >
        <Select
          label="Vuelo"
          options={flightOptions}
          value={flightId}
          onChange={(e) => setSelectedId(e.target.value)}
        />
        <Select
          label="Estado"
          options={STATUS_OPTIONS}
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        />
        <Button type="submit" disabled={!flightId || !status || pending}>
          Aplicar estado
        </Button>
        {error && (
          <p role="alert" className="text-sm text-sw-red sm:col-span-3">
            {error}
          </p>
        )}
      </form>
    </details>
  );
}
