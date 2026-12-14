"use client";

import { Button } from "@/components/ui/button";
import { StatePanel } from "@/components/ui/state-panel";

export default function InboxError({
  error,
  reset
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto max-w-[620px] pt-16">
      <StatePanel
        tone="error"
        title="The inbox could not be read"
        description="Nothing was changed. The request failed before the reading could be assembled; the API may be unavailable, or the session may have expired."
        action={
          <Button onClick={reset} variant="primary">
            Try again
          </Button>
        }
        detail={error.digest ? `Reference: ${error.digest}` : "No reference was returned."}
      />
    </div>
  );
}
