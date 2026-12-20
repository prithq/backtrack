import { Skeleton } from "@/components/ui/skeleton";

export default function InboxLoading() {
  return (
    <div className="pt-8 sm:pt-10" aria-busy="true">
      <span role="status" className="sr-only">Loading inbox</span>
      <Skeleton className="h-3 w-24" />
      <Skeleton className="mt-4 h-9 w-40" />
      <Skeleton className="mt-3 h-4 w-full max-w-md" />
      <div className="mt-8 flex items-center justify-between border-b border-rule pb-3">
        <Skeleton className="h-3 w-28" />
        <Skeleton className="h-7 w-20" />
      </div>
      <div className="mt-2 divide-y divide-rule">
        {Array.from({ length: 6 }).map((_, index) => (
          <div key={index} className="flex items-start gap-4 py-4">
            <Skeleton className="mt-1 size-2 rounded-full" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-1/3" />
            </div>
            <Skeleton className="h-7 w-20" />
          </div>
        ))}
      </div>
    </div>
  );
}
