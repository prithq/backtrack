import { PageSkeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <div aria-busy="true">
      <span role="status" className="sr-only">
        Loading workspace
      </span>
      <PageSkeleton />
    </div>
  );
}
