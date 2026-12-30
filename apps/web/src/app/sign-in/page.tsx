import { AccountArt } from "@/components/shell/account-art";
import type { Metadata } from "next";

import { redirect } from "next/navigation";
import { Suspense } from "react";

import { SignInForm } from "@/components/auth/sign-in-form";
import { BrandMark } from "@/components/shell/wordmark";
import { getSession } from "@/lib/auth";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage() {
  const session = await getSession();
  if (session) redirect("/");

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-7 bg-paper-sunk px-4 py-10">
      <BrandMark href="/" withName />
      <Suspense fallback={<p role="status">Loading sign in…</p>}>
        <div className="w-full max-w-[440px]">
          <AccountArt />
          <SignInForm />
        </div>
      </Suspense>
    </main>
  );
}
