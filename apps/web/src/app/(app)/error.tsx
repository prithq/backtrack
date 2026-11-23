"use client";

import Link from "next/link";

import { Button } from "@/components/ui/button";
import { StatePanel } from "@/components/ui/state-panel";

/**
 * Lives inside the application layout, so navigation and workspace context stay
 * visible while the failed segment is replaced.
 */
export default function ApplicationError({
  error,
  reset
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto max-w-[720px] pt-16">
      <StatePanel
        tone="error"
        title="This view could not load"
        description="The request failed before the page could render. Nothing was changed; the API may be unavailable, or the session may have expired."
        action={
          <>
            <Button onClick={reset} variant="primary">
              Try again
            </Button>
            <Link
              href="/"
              className="inline-flex h-9 items-center rounded-sm px-3.5 text-sm text-ink-soft transition-colors hover:text-ink"
            >
              Back to workspace
            </Link>
          </>
        }
        detail={error.digest ? `Reference: ${error.digest}` : "No reference was returned."}
      />
    </div>
  );
}
