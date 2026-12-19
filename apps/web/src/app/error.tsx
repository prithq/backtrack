"use client";

export default function ServiceError({ retry }: { retry: () => void }) {
  return (
    <main role="alert" className="mx-auto max-w-lg px-6 py-24">
      <h1 className="text-2xl font-semibold">Backtrack is unavailable</h1>
      <p className="my-4">We couldn’t load this page. Check your connection and try again.</p>
      <button className="rounded-sm bg-ink px-4 py-3 text-paper" onClick={retry}>
        Try again
      </button>
    </main>
  );
}
