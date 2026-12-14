import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { SignInForm } from "@/components/auth/sign-in-form";
import { Wordmark } from "@/components/shell/wordmark";
import { getSession } from "@/lib/auth";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage() {
  const session = await getSession();
  if (session) redirect("/");

  return (
    <main className="grid min-h-dvh bg-paper lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      <section className="hidden border-r border-rule bg-paper-sunk px-10 py-12 lg:flex lg:flex-col">
        <Wordmark />
        <div className="mt-auto max-w-[46ch] pb-8">
          <p className="font-mono text-2xs text-ink-muted">Maintenance intelligence</p>
          <h2 className="mt-4 font-display text-4xl font-medium tracking-[-0.02em] text-ink">
            What needs you next?
          </h2>
          <p className="mt-4 text-sm leading-6 text-ink-soft">
            Backtrack reads the GitHub records your workspace already trusts and
            turns them into a short, deterministic list of decisions: what is
            blocked, unowned, ageing, or waiting on a review.
          </p>
          <ul className="mt-8 space-y-3 border-t border-rule pt-6 text-xs text-ink-soft">
            <li className="flex gap-3">
              <span className="mt-[7px] size-1.5 shrink-0 bg-blue" aria-hidden="true" />
              Every score is reproducible from stored data.
            </li>
            <li className="flex gap-3">
              <span className="mt-[7px] size-1.5 shrink-0 bg-blue" aria-hidden="true" />
              Missing data is shown as missing, never estimated.
            </li>
            <li className="flex gap-3">
              <span className="mt-[7px] size-1.5 shrink-0 bg-blue" aria-hidden="true" />
              No notification, score, or AI summary without evidence.
            </li>
          </ul>
        </div>
      </section>

      <section className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-[420px]">
          <div className="lg:hidden">
            <Wordmark />
          </div>
          <div className="mt-10 lg:mt-0">
            <Suspense fallback={<p className="text-sm text-ink-muted">Loading sign in…</p>}>
              <SignInForm />
            </Suspense>
          </div>
          <p className="mt-6 text-center text-2xs text-ink-muted">
            <Link href="/states" className="hover:text-ink">
              Interface states
            </Link>
          </p>
        </div>
      </section>
    </main>
  );
}
