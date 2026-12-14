import type { FeedEntry } from '../dashboardEvents';

const timeFormatter = new Intl.DateTimeFormat('es-CO', {
  timeZone: 'America/Bogota',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

/** Newest first; the list is the live region, so each new entry is announced once (Q16). */
export function LiveActivityFeed({ entries }: { entries: readonly FeedEntry[] }) {
  return (
    <section aria-labelledby="activity-heading" className="flex flex-col gap-4">
      <h2 id="activity-heading" className="text-xl font-bold text-sw-charcoal">
        Actividad reciente
      </h2>
      <div className="rounded-sw-md border border-sw-border bg-sw-white shadow-sw-card">
        <ol
          aria-labelledby="activity-heading"
          aria-live="polite"
          className="divide-y divide-sw-border"
        >
          {entries.map((entry) => (
            <li key={entry.id} className="flex items-baseline gap-4 px-4 py-2.5 text-sm">
              <time
                dateTime={new Date(entry.at).toISOString()}
                className="shrink-0 tabular-nums text-sw-muted"
              >
                {timeFormatter.format(entry.at)}
              </time>
              <span data-feed-text className="text-sw-charcoal">
                {entry.text}
              </span>
            </li>
          ))}
        </ol>
        {entries.length === 0 && (
          <p className="px-4 py-3 text-sm text-sw-muted">Aún no hay actividad</p>
        )}
      </div>
    </section>
  );
}
