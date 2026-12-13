import { Skeleton } from '../../../components/ui/Skeleton';

/** Same box model as FlightCard so the list does not jump when results arrive. */
export function FlightCardSkeleton() {
  return (
    <div
      data-testid="flight-card-skeleton"
      className="flex flex-col gap-4 rounded-sw-md border border-sw-border bg-sw-white p-4 shadow-sw-card sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex flex-1 flex-col gap-2">
        <div className="flex items-center gap-3">
          <div className="flex w-20 shrink-0 flex-col items-center gap-1">
            <Skeleton className="h-8 w-16" />
            <Skeleton className="h-4 w-10" />
          </div>
          <Skeleton className="mx-2 h-px flex-1" />
          <div className="flex w-20 shrink-0 flex-col items-center gap-1">
            <Skeleton className="h-8 w-16" />
            <Skeleton className="h-4 w-10" />
          </div>
        </div>
        <div className="flex gap-3">
          <Skeleton className="h-5 w-16 rounded-sw-pill" />
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-5 w-32" />
        </div>
      </div>
      <div className="flex items-center justify-between gap-4 border-t border-sw-border pt-3 sm:w-56 sm:shrink-0 sm:flex-col sm:items-end sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0">
        <div className="flex flex-col gap-1 sm:items-end">
          <Skeleton className="h-3 w-16" />
          <Skeleton className="h-7 w-28" />
        </div>
        <Skeleton className="h-11 w-36 rounded-sw-md" />
      </div>
    </div>
  );
}
