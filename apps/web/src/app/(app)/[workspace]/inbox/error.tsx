"use client";

import { Button } from "@/components/ui/button";
import { StatePanel } from "@/components/ui/state-panel";

export default function InboxError({
  error,
  retry
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <div role="alert" className="mx-auto max-w-[620px] pt-16">
      <StatePanel
        tone="error"
        title="The inbox could not be read"
        description="Inbox data is unavailable. Try again or check your session."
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
