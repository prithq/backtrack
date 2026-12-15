"use client";

import { Button } from "@/components/ui/button";
import { StatePanel } from "@/components/ui/state-panel";

export default function PolicyError({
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
        title="The policy could not be read"
        description="Nothing was changed. The request failed before the policy status could be assembled; no GitHub action was performed."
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
