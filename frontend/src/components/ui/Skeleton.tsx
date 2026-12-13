/** Decorative placeholder; the surrounding region announces the loading state. */
export function Skeleton({ className = '' }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`block rounded-sw-sm bg-sw-border motion-safe:animate-pulse ${className}`}
    />
  );
}
