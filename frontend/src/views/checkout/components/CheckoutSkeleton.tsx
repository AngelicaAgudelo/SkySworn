import { Skeleton } from '../../../components/ui/Skeleton';

export function CheckoutSkeleton() {
  return (
    <div data-testid="checkout-skeleton" className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-5 w-80 max-w-full" />
      </div>
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <div className="flex w-full max-w-2xl flex-col gap-3 rounded-sw-lg bg-sw-white p-6 shadow-sw-card">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-11 w-full" />
          ))}
        </div>
        <Skeleton className="h-56 w-full max-w-2xl lg:w-80" />
      </div>
    </div>
  );
}
