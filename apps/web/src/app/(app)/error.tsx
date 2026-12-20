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
  retry
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <div className="mx-auto max-w-[720px] pt-16">
      <StatePanel
        tone="error"
        title="This view could not load"
        description="Try again or sign in if your session has expired."
        action={
          <>
            <Button onClick={retry} variant="primary">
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
