import { useState } from 'react';

/**
 * Inline errors wait until the person leaves the field once (or asks to see every missing field
 * with `revealAll`); then they follow every keystroke.
 */
export function useTouched<K extends string>(revealAll = false) {
  const [touched, setTouched] = useState<ReadonlySet<K>>(new Set());
  const touch = (field: K) =>
    setTouched((current) => (current.has(field) ? current : new Set(current).add(field)));
  const shown = (field: K, error: string | null | undefined) =>
    revealAll || touched.has(field) ? (error ?? undefined) : undefined;
  return { touch, shown };
}
