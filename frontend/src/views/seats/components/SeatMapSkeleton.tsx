import { Skeleton } from '../../../components/ui/Skeleton';

export function SeatMapSkeleton() {
  return (
    <div data-testid="seat-map-skeleton" className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-5 w-80 max-w-full" />
      </div>
      <div className="flex w-full max-w-lg flex-col gap-3 rounded-sw-lg bg-sw-white p-6 shadow-sw-card">
        <Skeleton className="h-7 w-full" />
        {Array.from({ length: 8 }, (_, i) => (
          <Skeleton key={i} className="mx-auto h-9 w-72 max-w-full" />
        ))}
      </div>
    </div>
  );
}
