"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api/client";
import { authClient } from "@/lib/auth-client";

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export function CreateWorkspaceForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const finalSlug = slugify(slug || name);
    if (finalSlug.length < 2) {
      setError("Choose a name that produces a workspace address of at least two characters.");
      return;
    }

    setPending(true);

    try {
      const workspace = await api.createWorkspace({ name, slug: finalSlug });
      await authClient.organization.setActive({ organizationId: workspace.id }).catch(() => undefined);
      router.replace(`/${workspace.slug}`);
      router.refresh();
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "The workspace could not be created. Try again."
      );
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="mt-7 space-y-5">
      <div>
        <label htmlFor="workspace-name" className="text-xs font-medium text-ink">
          Workspace name
        </label>
        <input
          id="workspace-name"
          name="name"
          required
          autoComplete="organization"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            if (!slugEdited) setSlug(slugify(event.target.value));
          }}
          className="field mt-1.5"
          placeholder="Harbor Labs"
        />
        <p className="mt-1 text-2xs text-ink-muted">
          The organisation that will own GitHub App installations and repositories.
        </p>
      </div>

      <div>
        <label htmlFor="workspace-slug" className="text-xs font-medium text-ink">
          Address
        </label>
        <div className="mt-1.5 flex items-center gap-2">
          <span className="text-xs text-ink-muted">backtrack.app/</span>
          <input
            id="workspace-slug"
            name="slug"
            required
            pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
            value={slug}
            onChange={(event) => {
              setSlugEdited(true);
              setSlug(slugify(event.target.value));
            }}
            className="field flex-1"
            placeholder="harbor-labs"
          />
        </div>
        <p className="mt-1 text-2xs text-ink-muted">
          Lowercase letters, numbers, and hyphens. This becomes the workspace URL.
        </p>
      </div>

      {error ? (
        <p role="alert" className="rounded-sm border-l-2 border-rust bg-rust-soft px-3 py-2 text-xs text-rust">
          {error}
        </p>
      ) : null}

      <Button type="submit" variant="accent" size="lg" disabled={pending}>
        {pending ? "Creating workspace…" : "Create workspace"}
      </Button>

      <p className="flex items-start gap-2 text-2xs leading-relaxed text-ink-muted">
        <Icon name="lock" size={13} className="mt-0.5 shrink-0" />
        You become the owner. Repositories are not readable until you install the
        GitHub App and choose which ones to activate.
      </p>
    </form>
  );
}
