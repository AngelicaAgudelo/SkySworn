import { useEffect } from 'react';

export interface ToastMessage {
  /** A new id restarts the timer even when the text repeats. */
  id: number;
  message: string;
}

const DURATION_MS = 4000;

/**
 * The live region is always mounted so screen readers announce the first message too.
 * Pass a stable `onDismiss`: a new identity restarts the timer.
 */
export function Toast({ toast, onDismiss }: { toast: ToastMessage | null; onDismiss: () => void }) {
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(onDismiss, DURATION_MS);
    return () => clearTimeout(timer);
  }, [toast, onDismiss]);

  return (
    <div
      data-testid="toast-region"
      aria-live="polite"
      aria-atomic="true"
      className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4"
    >
      {toast && (
        <p className="rounded-sw-md bg-sw-charcoal px-4 py-3 text-sm text-sw-white shadow-sw-card">
          {toast.message}
        </p>
      )}
    </div>
  );
}
