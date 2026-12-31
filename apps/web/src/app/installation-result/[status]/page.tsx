import Link from "next/link";
import { Wordmark } from "@/components/shell/wordmark";

const messages = {
  connected: ["GitHub connected", "Open workspace settings to review repository access."],
  denied: ["Owner verification required", "Use the linked GitHub account that owns the installation or is an active organisation owner. You must also manage this workspace."],
  unavailable: ["GitHub verification unavailable", "Check the GitHub App configuration and permissions, then try again from settings."],
  expired: ["Verification ended", "This request is invalid, expired or already used. Start again from workspace settings."],
  identity: ["Sign in again", "Use your linked GitHub account and start verification again from settings."]
};

export default async function InstallationResult({ params }: { params: Promise<{ status: string }> }) {
  const { status } = await params;
  const [title, detail] = Object.hasOwn(messages, status)
    ? messages[status as keyof typeof messages] : messages.expired;
  return (
    <main className="mx-auto max-w-lg px-6 py-16 text-ink">
      <Wordmark />
      <h1 className="mt-10 font-display text-3xl">{title}</h1>
      <p className="mt-3 text-sm leading-6 text-ink-soft">{detail}</p>
      <Link className="mt-6 inline-block text-sm font-semibold text-blue underline" href="/">
        Return to Backtrack
      </Link>
    </main>
  );
}
