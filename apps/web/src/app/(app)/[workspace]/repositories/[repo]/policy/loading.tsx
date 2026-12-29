import { Skeleton } from "@/components/ui/skeleton";

export default function PolicyLoading() {
  return (
    <div className="pt-6 sm:pt-8" role="status" aria-busy="true" aria-label="Loading policy">
      <Skeleton className="h-3 w-48" />
      <div className="mt-4 flex items-start justify-between gap-8">
        <div className="space-y-3">
          <Skeleton className="h-9 w-32" />
          <Skeleton className="h-4 w-full max-w-xl" />
        </div>
        <Skeleton className="hidden h-8 w-44 sm:block" />
      </div>
      <div className="mt-6 flex gap-5 border-b border-rule pb-3">
        {Array.from({ length: 6 }).map((_, index) => (
          <Skeleton key={index} className="h-3 w-16" />
        ))}
      </div>
      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.7fr)]">
        <div className="space-y-3">
          <Skeleton className="h-3 w-32" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="mt-5 h-3 w-24" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-3/4" />
        </div>
        <div className="space-y-3">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      </div>
    </div>
  );
}
