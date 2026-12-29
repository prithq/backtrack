export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`skeleton rounded-xs ${className}`} aria-hidden="true" />;
}

export function TextSkeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="space-y-2.5" aria-hidden="true">
      {Array.from({ length: lines }).map((_, index) => (
        <Skeleton key={index} className="h-3" />
      ))}
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div className="pt-6 sm:pt-8" role="status" aria-busy="true" aria-label="Loading repository">
      <Skeleton className="h-3 w-40" />
      <div className="mt-4 flex items-start justify-between gap-8">
        <div className="w-full max-w-xl space-y-3">
          <Skeleton className="h-7 w-56 max-w-full" />
          <Skeleton className="h-4 w-full" />
        </div>
        <Skeleton className="hidden h-8 w-28 sm:block" />
      </div>

      <div className="mt-6 flex gap-5 border-b border-rule pb-3">
        {Array.from({ length: 5 }).map((_, index) => (
          <Skeleton key={index} className="h-3 w-16" />
        ))}
      </div>

      <div className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-rule bg-rule lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="bg-paper px-4 py-4">
            <Skeleton className="h-2.5 w-24" />
            <Skeleton className="mt-3 h-6 w-16" />
            <Skeleton className="mt-3 h-2.5 w-28" />
          </div>
        ))}
      </div>

      <div className="mt-6 grid gap-px overflow-hidden rounded-md border border-rule bg-rule lg:grid-cols-[1.35fr_1fr]">
        <div className="bg-paper p-6">
          <Skeleton className="h-3 w-28" />
          <Skeleton className="mt-5 h-12 w-40" />
          <Skeleton className="mt-6 h-2 w-full" />
        </div>
        <div className="bg-paper p-6">
          <Skeleton className="h-3 w-24" />
          <div className="mt-5 space-y-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <div key={index} className="space-y-2">
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-2.5 w-2/3" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
