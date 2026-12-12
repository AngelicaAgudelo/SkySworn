import { useId, type InputHTMLAttributes } from 'react';
import { FieldShell } from './FieldShell';
import { errorId, FIELD_CONTROL_CLASS, fieldBorder } from './fieldStyles';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
}

/** Input con label y error inline accesible. */
export function Input({ label, error, id, className = '', ...props }: InputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  return (
    <FieldShell id={inputId} label={label} error={error}>
      <input
        id={inputId}
        aria-invalid={error ? 'true' : 'false'}
        aria-describedby={error ? errorId(inputId) : undefined}
        className={`${FIELD_CONTROL_CLASS} ${fieldBorder(error)} ${className}`}
        {...props}
      />
    </FieldShell>
  );
}
