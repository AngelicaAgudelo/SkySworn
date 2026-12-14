import { useEffect } from 'react';

export interface ToastMessage {
  /** A new id restarts the timer even when the text repeats. */
  id: number;
  message: string;
}

const DURATION_MS = 4000;

const PLACEMENT = {
  bottom: 'bottom-6',
  // Inside the 73 px header band: at the top of a page it covers no content.
  top: 'top-4',
  // Keeps narrow-viewport toasts clear of a sticky bottom bar while staying at the bottom on desktop.
  'above-sticky': 'top-20 lg:bottom-6 lg:top-auto',
} as const;

export type ToastPlacement = keyof typeof PLACEMENT;

/**
 * The live region is always mounted so screen readers announce the first message too.
 * Pass a stable `onDismiss`: a new identity restarts the timer.
 */
export function Toast({
  toast,
  onDismiss,
  placement = 'bottom',
}: {
  toast: ToastMessage | null;
  onDismiss: () => void;
  placement?: ToastPlacement;
}) {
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
      className={`pointer-events-none fixed inset-x-0 z-50 flex justify-center px-4 ${PLACEMENT[placement]}`}
    >
      {toast && (
        <p className="rounded-sw-md bg-sw-charcoal px-4 py-3 text-sm text-sw-white shadow-sw-card">
          {toast.message}
        </p>
      )}
    </div>
  );
}
