import { useState } from 'react';

/** Inline errors wait until the person leaves the field once; then they follow every keystroke. */
export function useTouched<K extends string>() {
  const [touched, setTouched] = useState<ReadonlySet<K>>(new Set());
  const touch = (field: K) =>
    setTouched((current) => (current.has(field) ? current : new Set(current).add(field)));
  const shown = (field: K, error: string | null | undefined) =>
    touched.has(field) ? (error ?? undefined) : undefined;
  return { touch, shown };
}
