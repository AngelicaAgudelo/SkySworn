import { useMemo, useState, type FormEvent } from 'react';
import { AIRPORTS, type FlightSearchQuery } from '@skysworn/shared';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { Select } from '../../../components/ui/Select';
import { todayUtc } from '../../../utils/dates';
import {
  toSearchQuery,
  validateSearchForm,
  type SearchFormField,
  type SearchFormValues,
} from '../searchForm';

const AIRPORT_OPTIONS = AIRPORTS.map((a) => ({ value: a.code, label: `${a.code} — ${a.city}` }));
const EMPTY: SearchFormValues = { origin: '', destination: '', departureDate: '' };

export interface SearchBarProps {
  onSearch: (query: FlightSearchQuery) => void;
  loading?: boolean;
  /** Fecha mínima seleccionable (`YYYY-MM-DD`, UTC). Por defecto, hoy UTC. */
  today?: string;
}

/** Barra de búsqueda (S1: solo ida) con validación inline por campo. */
export function SearchBar({ onSearch, loading = false, today = todayUtc() }: SearchBarProps) {
  const [values, setValues] = useState<SearchFormValues>(EMPTY);
  const [touched, setTouched] = useState<Partial<Record<SearchFormField, boolean>>>({});

  const errors = useMemo(() => validateSearchForm(values, today), [values, today]);
  const isValid = Object.keys(errors).length === 0;

  // Un error se muestra cuando el usuario ya tocó el campo; origen = destino se avisa
  // en cuanto ambos tienen valor, sin esperar al envío.
  const visibleError = (field: SearchFormField): string | undefined => {
    const sameRoute = field === 'destination' && values.origin !== '' && values.destination !== '';
    return touched[field] || sameRoute ? errors[field] : undefined;
  };

  const update = (field: SearchFormField) => (value: string) => {
    setValues((prev) => ({ ...prev, [field]: value }));
    setTouched((prev) => ({ ...prev, [field]: true }));
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isValid || loading) {
      setTouched({ origin: true, destination: true, departureDate: true });
      return;
    }
    onSearch(toSearchQuery(values));
  };

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      aria-label="Buscar vuelos"
      className="rounded-sw-lg bg-sw-white p-4 shadow-sw-card sm:p-6"
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_auto] lg:items-start">
        <Select
          label="Origen"
          options={AIRPORT_OPTIONS}
          value={values.origin}
          error={visibleError('origin')}
          onChange={(e) => update('origin')(e.target.value)}
        />
        <Select
          label="Destino"
          options={AIRPORT_OPTIONS}
          value={values.destination}
          error={visibleError('destination')}
          onChange={(e) => update('destination')(e.target.value)}
        />
        <Input
          label="Fecha de ida"
          type="date"
          min={today}
          value={values.departureDate}
          error={visibleError('departureDate')}
          onChange={(e) => update('departureDate')(e.target.value)}
        />
        <Button type="submit" disabled={!isValid || loading} className="w-full lg:mt-6 lg:w-auto">
          {loading ? 'Buscando…' : 'Buscar vuelos'}
        </Button>
      </div>
    </form>
  );
}
