import type { ReactNode } from 'react';
import { errorId } from './fieldStyles';

/** Label + control + mensaje de error inline (rojo de marca, asociado por aria-describedby). */
export function FieldShell({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium text-sw-charcoal">
        {label}
      </label>
      {children}
      {error && (
        <p id={errorId(id)} className="text-sm text-sw-red">
          {error}
        </p>
      )}
    </div>
  );
}
