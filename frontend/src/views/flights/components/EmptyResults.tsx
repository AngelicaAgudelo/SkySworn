import travelCalmIcon from '@brand/icons/travel-calm.png';

export function EmptyResults({ message, suggestion }: { message: string; suggestion: string }) {
  return (
    <div
      data-testid="empty-results"
      className="flex items-center gap-4 rounded-sw-md bg-sw-white p-5 shadow-sw-card"
    >
      <img src={travelCalmIcon} alt="" className="h-14 w-14 shrink-0 object-contain" />
      <div className="flex flex-col gap-1">
        <p className="font-heading font-semibold text-sw-charcoal">{message}</p>
        <p className="text-sm text-sw-muted">{suggestion}</p>
      </div>
    </div>
  );
}
