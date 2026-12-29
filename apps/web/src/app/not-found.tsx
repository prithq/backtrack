
import { ButtonLink } from "@/components/ui/button";
import { BrandMark } from "@/components/shell/wordmark";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center bg-paper px-6">
      <div className="w-full max-w-[46ch]">
        <BrandMark href="/" withName />
        <p className="mt-12 font-mono text-2xs text-ink-muted">404</p>
        <h1 className="display mt-3 text-[2.75rem] text-ink">This page is not here.</h1>
        <p className="mt-4 text-sm leading-relaxed text-ink-soft">
          The workspace or repository does not exist, or the signed-in account is not
          a member of it.
        </p>
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <ButtonLink href="/" variant="accent">
            Back to workspace
          </ButtonLink>
        </div>
      </div>
    </main>
  );
}
