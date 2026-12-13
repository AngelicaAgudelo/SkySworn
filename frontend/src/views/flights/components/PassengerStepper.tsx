import { useId } from 'react';
import { MAX_PASSENGERS, MIN_PASSENGERS } from '@skysworn/shared';
import { BrandIcon } from '../../../components/ui/BrandIcon';
import { FIELD_HEIGHT_CLASS } from '../../../components/ui/fieldStyles';

const STEP_BUTTON_CLASS =
  'flex h-8 w-8 items-center justify-center rounded-sw-pill text-sw-red transition-colors hover:bg-sw-ivory focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sw-orange disabled:cursor-not-allowed disabled:text-sw-muted disabled:opacity-50 disabled:hover:bg-transparent';

function StepGlyph({ path }: { path: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className="h-4 w-4"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
    >
      <path d={path} />
    </svg>
  );
}

export interface PassengerStepperProps {
  value: number;
  onChange: (value: number) => void;
  className?: string;
}

export function PassengerStepper({ value, onChange, className = '' }: PassengerStepperProps) {
  const labelId = useId();
  return (
    <div className={`flex flex-col gap-1 ${className}`}>
      <span id={labelId} className="text-sm font-medium text-sw-charcoal">
        Pasajeros
      </span>
      <div
        role="group"
        aria-labelledby={labelId}
        className={`flex ${FIELD_HEIGHT_CLASS} items-center justify-center gap-1 rounded-sw-sm border border-sw-border bg-sw-white pl-3 pr-1`}
      >
        <BrandIcon name="passenger" className="mr-2 h-5 w-5 text-sw-red" />
        <button
          type="button"
          aria-label="Quitar un pasajero"
          disabled={value <= MIN_PASSENGERS}
          onClick={() => onChange(value - 1)}
          className={STEP_BUTTON_CLASS}
        >
          <StepGlyph path="M3 8h10" />
        </button>
        <span
          data-testid="passenger-count"
          aria-live="polite"
          aria-atomic="true"
          className="w-6 text-center font-heading font-bold tabular-nums text-sw-charcoal"
        >
          {value}
          <span className="sr-only">{value === 1 ? ' pasajero' : ' pasajeros'}</span>
        </span>
        <button
          type="button"
          aria-label="Agregar un pasajero"
          disabled={value >= MAX_PASSENGERS}
          onClick={() => onChange(value + 1)}
          className={STEP_BUTTON_CLASS}
        >
          <StepGlyph path="M3 8h10M8 3v10" />
        </button>
      </div>
    </div>
  );
}
