export type ConnectionState = 'live' | 'reconnecting' | 'unsynced';

const LABELS: Record<ConnectionState, string> = {
  live: 'En vivo',
  reconnecting: 'Reconectando…',
  unsynced: 'Sin sincronizar',
};

const DOT: Record<ConnectionState, string> = {
  live: 'bg-sw-orange',
  reconnecting: 'bg-sw-peach',
  unsynced: 'bg-sw-red',
};

export function ConnectionIndicator({ state }: { state: ConnectionState }) {
  return (
    <span
      data-testid="connection-indicator"
      data-state={state}
      className="inline-flex items-center gap-2 whitespace-nowrap text-sm font-semibold text-sw-charcoal"
    >
      <span aria-hidden="true" className={`h-2 w-2 rounded-full ${DOT[state]}`} />
      {LABELS[state]}
    </span>
  );
}
