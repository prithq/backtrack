"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";

import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { signIn, signUp } from "@/lib/auth-client";

type Mode = "signin" | "signup";

function safeNext(value: string | null): string {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/";
  return value;
}

export function SignInForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = safeNext(searchParams.get("next"));

  const [mode, setMode] = useState<Mode>("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<"credentials" | "github" | null>(null);

  async function finish() {
    router.replace(next);
    router.refresh();
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending("credentials");

    try {
      const result =
        mode === "signin"
          ? await signIn.email({ email, password })
          : await signUp.email({ name, email, password });

      if (result.error) {
        setError(result.error.message ?? "The credentials could not be accepted.");
        return;
      }

      await finish();
    } catch {
      setError("The authentication service could not be reached.");
    } finally {
      setPending(null);
    }
  }

  async function onGitHub() {
    setError(null);
    setPending("github");

    try {
      await signIn.social({
        provider: "github",
        callbackURL: `${window.location.origin}${next}`
      });
    } catch {
      setError("GitHub sign-in is not available on this server.");
      setPending(null);
    }
  }

  return (
    <div className="w-full max-w-[420px]">
      <div className="rounded-md border border-rule bg-paper p-6 shadow-overlay sm:p-7">
        <div className="flex items-baseline justify-between gap-4">
          <h1 className="text-xl font-semibold tracking-[-0.02em] text-ink">
            {mode === "signin" ? "Sign in to Backtrack" : "Create your account"}
          </h1>
        </div>
        <p className="mt-1.5 text-sm leading-6 text-ink-soft">
          {mode === "signin"
            ? "Use the GitHub account you maintain with, or an email and password."
            : "Create an account, then connect a workspace to your GitHub App installation."}
        </p>

        <form onSubmit={onSubmit} className="mt-6 space-y-4">
          {mode === "signup" ? (
            <div>
              <label htmlFor="name" className="text-xs font-medium text-ink">
                Name
              </label>
              <input
                id="name"
                name="name"
                type="text"
                autoComplete="name"
                required
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="field mt-1.5"
              />
            </div>
          ) : null}

          <div>
            <label htmlFor="email" className="text-xs font-medium text-ink">
              Email
            </label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="field mt-1.5"
            />
          </div>

          <div>
            <label htmlFor="password" className="text-xs font-medium text-ink">
              Password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete={mode === "signin" ? "current-password" : "new-password"}
              required
              minLength={8}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="field mt-1.5"
            />
            {mode === "signup" ? (
              <p className="mt-1 text-2xs text-ink-muted">At least 8 characters.</p>
            ) : null}
          </div>

          {error ? (
            <p role="alert" className="rounded-sm border-l-2 border-rust bg-rust-soft px-3 py-2 text-xs text-rust">
              {error}
            </p>
          ) : null}

          <Button
            type="submit"
            variant="accent"
            size="lg"
            className="w-full"
            disabled={pending !== null}
          >
            {pending === "credentials"
              ? "Please wait…"
              : mode === "signin"
                ? "Sign in"
                : "Create account"}
          </Button>
        </form>

        <div className="my-5 flex items-center gap-3 text-2xs text-ink-muted">
          <span className="h-px flex-1 bg-rule" />
          or
          <span className="h-px flex-1 bg-rule" />
        </div>

        <Button
          variant="secondary"
          size="lg"
          className="w-full"
          onClick={onGitHub}
          disabled={pending !== null}
        >
          <Icon name="repositories" size={16} />
          Continue with GitHub
        </Button>

        <p className="mt-4 text-center text-2xs text-ink-muted">
          {mode === "signin" ? "No account yet?" : "Already have an account?"}{" "}
          <button
            type="button"
            onClick={() => {
              setMode(mode === "signin" ? "signup" : "signin");
              setError(null);
            }}
            className="font-medium text-blue hover:underline"
          >
            {mode === "signin" ? "Create one" : "Sign in"}
          </button>
        </p>
      </div>

      <p className="mt-5 text-center text-2xs leading-relaxed text-ink-muted">
        Backtrack reads repositories through a GitHub App. Installing the app is
        a separate step after sign-in and is always explicit.{" "}
        <Link href="/states" className="font-medium text-blue hover:underline">
          Review interface states
        </Link>
      </p>
    </div>
  );
}
