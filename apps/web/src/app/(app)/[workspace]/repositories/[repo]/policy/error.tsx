"use client";

import { Button } from "@/components/ui/button";
import { StatePanel } from "@/components/ui/state-panel";

export default function PolicyError({
  error,
  retry
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <div className="mx-auto max-w-[620px] pt-16">
      <StatePanel
        tone="error"
        title="The policy could not be read"
        description="The policy is unavailable and no GitHub action was performed. Try again."
        action={
          <Button onClick={retry} variant="primary">
            Try again
          </Button>
        }
        detail={error.digest ? `Reference: ${error.digest}` : "No reference was returned."}
      />
    </div>
  );
}
