import { useMemo, useState, type FormEvent } from 'react';
import { AIRPORTS, TripType, type FlightSearchQuery } from '@skysworn/shared';
import { BrandIcon } from '../../../components/ui/BrandIcon';
import { Button } from '../../../components/ui/Button';
import { FIELD_HEIGHT_CLASS } from '../../../components/ui/fieldStyles';
import { Input } from '../../../components/ui/Input';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { Select } from '../../../components/ui/Select';
import { todayUtc } from '../../../utils/dates';
import {
  EMPTY_SEARCH_FORM,
  swapRoute,
  toSearchQuery,
  validateSearchForm,
  withPassengers,
  withTripType,
  type SearchFormField,
  type SearchFormValues,
} from '../searchForm';
import { PassengerStepper } from './PassengerStepper';

const AIRPORT_OPTIONS = AIRPORTS.map((a) => ({ value: a.code, label: `${a.code} — ${a.city}` }));
const TRIP_TYPE_OPTIONS = [
  { value: TripType.ONE_WAY, label: 'Solo ida' },
  { value: TripType.ROUND_TRIP, label: 'Ida y vuelta' },
] as const;

export interface SearchBarProps {
  onSearch: (query: FlightSearchQuery) => void;
  /** Called on every stepper change with the form's query, or `null` while the form is invalid. */
  onPassengersChange?: (query: FlightSearchQuery | null) => void;
  loading?: boolean;
  /** `YYYY-MM-DD` in UTC; defaults to today UTC. */
  today?: string;
}

export function SearchBar({
  onSearch,
  onPassengersChange,
  loading = false,
  today = todayUtc(),
}: SearchBarProps) {
  const [values, setValues] = useState<SearchFormValues>(EMPTY_SEARCH_FORM);
  const [touched, setTouched] = useState<Partial<Record<SearchFormField, boolean>>>({});

  const errors = useMemo(() => validateSearchForm(values, today), [values, today]);
  const isValid = Object.keys(errors).length === 0;

  const isRoundTrip = values.tripType === TripType.ROUND_TRIP;

  // Errors show once a field is touched; origin = destination and a return before the
  // departure show as soon as both values are set.
  const visibleError = (field: SearchFormField): string | undefined => {
    const sameRoute = field === 'destination' && values.origin !== '' && values.destination !== '';
    const datePair =
      field === 'returnDate' && values.departureDate !== '' && values.returnDate !== '';
    return touched[field] || sameRoute || datePair ? errors[field] : undefined;
  };

  const changeTripType = (tripType: TripType) => {
    setValues((prev) => withTripType(prev, tripType));
    setTouched((prev) => ({ ...prev, returnDate: false }));
  };

  const update = (field: SearchFormField) => (value: string) => {
    setValues((prev) => ({ ...prev, [field]: value }));
    setTouched((prev) => ({ ...prev, [field]: true }));
  };

  const changePassengers = (passengers: number) => {
    const next = withPassengers(values, passengers);
    setValues(next);
    const nextIsValid = Object.keys(validateSearchForm(next, today)).length === 0;
    onPassengersChange?.(nextIsValid ? toSearchQuery(next) : null);
  };

  const swap = () => {
    setValues(swapRoute);
    setTouched((prev) => ({ ...prev, origin: true, destination: true }));
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isValid || loading) {
      setTouched({ origin: true, destination: true, departureDate: true, returnDate: true });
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
      <div className="mb-4">
        <SegmentedControl
          label="Tipo de viaje"
          options={TRIP_TYPE_OPTIONS}
          value={values.tripType}
          onChange={changeTripType}
        />
      </div>
      <div
        className={`grid gap-4 sm:grid-cols-2 lg:items-start ${
          isRoundTrip ? 'lg:grid-cols-4' : 'lg:grid-cols-[2fr_1fr_auto_auto]'
        }`}
      >
        <div
          className={`grid grid-cols-[1fr_auto_1fr] items-start gap-2 sm:col-span-2 ${
            isRoundTrip ? '' : 'lg:col-span-1'
          }`}
        >
          <Select
            label="Origen"
            options={AIRPORT_OPTIONS}
            value={values.origin}
            error={visibleError('origin')}
            onChange={(e) => update('origin')(e.target.value)}
          />
          <button
            type="button"
            onClick={swap}
            aria-label="Invertir origen y destino"
            title="Invertir origen y destino"
            className={`mt-6 flex ${FIELD_HEIGHT_CLASS} w-10 items-center justify-center rounded-sw-pill border border-sw-border bg-sw-white text-sw-red transition-colors hover:border-sw-orange hover:bg-sw-ivory`}
          >
            <BrandIcon name="swap" className="h-5 w-5" />
          </button>
          <Select
            label="Destino"
            options={AIRPORT_OPTIONS}
            value={values.destination}
            error={visibleError('destination')}
            onChange={(e) => update('destination')(e.target.value)}
          />
        </div>
        <Input
          label="Fecha de ida"
          type="date"
          min={today}
          value={values.departureDate}
          error={visibleError('departureDate')}
          onChange={(e) => update('departureDate')(e.target.value)}
        />
        {isRoundTrip && (
          <Input
            label="Fecha de regreso"
            type="date"
            min={values.departureDate > today ? values.departureDate : today}
            value={values.returnDate}
            error={visibleError('returnDate')}
            onChange={(e) => update('returnDate')(e.target.value)}
          />
        )}
        <PassengerStepper
          value={values.passengers}
          onChange={changePassengers}
          className={isRoundTrip ? 'lg:col-span-2' : undefined}
        />
        <Button
          type="submit"
          disabled={!isValid || loading}
          className={`w-full lg:mt-6 ${
            isRoundTrip ? 'sm:mt-6 lg:col-span-2' : 'sm:col-span-2 lg:col-span-1 lg:w-auto'
          }`}
        >
          {loading ? 'Buscando…' : 'Buscar vuelos'}
        </Button>
      </div>
    </form>
  );
}
