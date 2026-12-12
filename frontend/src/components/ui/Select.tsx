import { useId, type SelectHTMLAttributes } from 'react';
import { FieldShell } from './FieldShell';
import { errorId, FIELD_CONTROL_CLASS, fieldBorder } from './fieldStyles';

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  options: SelectOption[];
  placeholder?: string;
  error?: string;
}

/** Select nativo (accesible por teclado) con label y error inline. */
export function Select({
  label,
  options,
  placeholder = 'Selecciona',
  error,
  id,
  className = '',
  ...props
}: SelectProps) {
  const generatedId = useId();
  const selectId = id ?? generatedId;
  return (
    <FieldShell id={selectId} label={label} error={error}>
      <select
        id={selectId}
        aria-invalid={error ? 'true' : 'false'}
        aria-describedby={error ? errorId(selectId) : undefined}
        className={`${FIELD_CONTROL_CLASS} ${fieldBorder(error)} ${className}`}
        {...props}
      >
        <option value="">{placeholder}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </FieldShell>
  );
}
