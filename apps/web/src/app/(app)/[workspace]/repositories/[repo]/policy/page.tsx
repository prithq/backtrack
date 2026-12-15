import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Icon } from "@/components/icons";
import { PolicyControls } from "@/components/policy/policy-controls";
import { PolicyEvaluations } from "@/components/policy/policy-evaluations";
import { PolicyRules } from "@/components/policy/policy-rules";
import { MetaItem, PageHeader } from "@/components/shell/page-header";
import { Tabs } from "@/components/shell/tabs";
import { Notice } from "@/components/ui/notice";
import { SectionHeading } from "@/components/ui/section-heading";
import { Status } from "@/components/ui/tag";
import {
  findRepositoryByName,
  getPolicyEvaluations,
  getRepositoryPolicy
} from "@/lib/api/queries";
import type { PolicyStatus } from "@/lib/api/types";
import { canManageWorkspace } from "@/lib/auth";
import { formatDateTime, formatRelativeTime } from "@/lib/dates";
import { repositoryTabs, route } from "@/lib/navigation";
import { resolveWorkspace } from "@/lib/workspace";

type Params = { workspace: string; repo: string };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { repo } = await params;
  return { title: `${decodeURIComponent(repo)} — policy` };
}

const statusText: Record<PolicyStatus, string> = {
  not_synced: "Not synced",
  valid: "Valid",
  invalid: "Invalid",
  missing: "No policy file",
  permission_required: "Contents permission required",
  unavailable: "Unavailable"
};

const statusTone = (
  status: PolicyStatus
): "neutral" | "green" | "amber" | "rust" => {
  if (status === "valid") return "green";
  if (status === "invalid") return "rust";
  if (status === "permission_required" || status === "unavailable") return "amber";
  return "neutral";
};

const short = (value: string | null | undefined, length = 10) =>
  value ? `${value.slice(0, length)}…` : "—";

export default async function RepositoryPolicyPage({
  params
}: {
  params: Promise<Params>;
}) {
  const { workspace: slug, repo } = await params;
  const workspace = await resolveWorkspace(slug);
  const repository = await findRepositoryByName(workspace.id, repo);
  if (!repository) notFound();

  const [policy, evaluations] = await Promise.all([
    getRepositoryPolicy(workspace.id, repository.id),
    getPolicyEvaluations(workspace.id, repository.id, { limit: 20 }).catch(
      () => null
    )
  ]);

  const canManage =
    canManageWorkspace(workspace.memberRole) ||
    (workspace.memberRoles ?? []).some(
      (role) => role === "owner" || role === "admin"
    );
  const source = policy.source ?? policy.lastValidSource;
  const policySourceLabel = policy.source
    ? "Current policy source"
    : "Last valid policy source";

  return (
    <>
      <PageHeader
        breadcrumbs={[
          { label: workspace.name, href: route.workspace(workspace.slug) },
          { label: "Repositories", href: route.repositories(workspace.slug) },
          { label: repository.name, href: route.repository(workspace.slug, repository.name) },
          { label: "Policy" }
        ]}
        title="Policy"
        description="Repository-level rules that decide what Backtrack may recommend. Stage 11 is shadow-only: it records what would happen and never writes to GitHub."
        meta={
          <>
            <Status tone={statusTone(policy.status)}>
              {statusText[policy.status]}
            </Status>
            <MetaItem>
              {policy.mode === "shadow"
                ? "Shadow mode"
                : policy.mode === "disabled"
                  ? "Mode disabled"
                  : "Mode not set"}
            </MetaItem>
            <MetaItem>
              <Icon name="clock" size={13} />
              {policy.lastSyncedAt
                ? `Read ${formatRelativeTime(policy.lastSyncedAt)}`
                : "Not read yet"}
            </MetaItem>
            {policy.revision ? (
              <MetaItem>
                Revision <span className="font-mono">{short(policy.revision.contentSha)}</span>
              </MetaItem>
            ) : null}
          </>
        }
        actions={
          <PolicyControls
            organizationId={workspace.id}
            repositoryId={repository.id}
            canManage={canManage}
            status={policy.status}
            mode={policy.mode}
          />
        }
      >
        <div className="mt-5">
          <Tabs
            items={repositoryTabs(workspace.slug, repository.name)}
            label={`${repository.name} sections`}
          />
        </div>
      </PageHeader>

      <div className="mt-6">
        <Notice tone="info" title="Shadow mode only">
          Policy evaluation never executes a GitHub action. Configured{" "}
          <span className="font-mono">act</span> and{" "}
          <span className="font-mono">act_with_undo</span> are validated but capped
          at <span className="font-mono">suggest</span>; every recommendation
          requires maintainer approval. Hard safety checks still apply.
        </Notice>
      </div>

      <section aria-labelledby="policy-status" className="mt-10">
        <SectionHeading
          id="policy-status"
          title="Policy status"
          aside={policy.active ? "Active" : "Not active"}
          description="A policy must be valid and active before a shadow evaluation can run."
        />

        <dl className="mt-2 divide-y divide-rule border-y border-rule text-xs">
          {[
            { label: "Status", value: statusText[policy.status] },
            {
              label: "Mode",
              value:
                policy.mode === "shadow"
                  ? "Shadow"
                  : policy.mode === "disabled"
                    ? "Disabled"
                    : "Not set"
            },
            { label: "Source", value: policy.sourcePath },
            { label: "Branch", value: policy.sourceBranch },
            {
              label: "Last read",
              value: policy.lastSyncedAt ? formatDateTime(policy.lastSyncedAt) : "Never"
            },
            {
              label: "Freshness",
              value: policy.stale
                ? "Older than 24 hours. Refresh before relying on it."
                : "Read within the last 24 hours"
            },
            {
              label: "Permissions",
              value: `Contents read: ${policy.permissions.contentsRead ? "yes" : "no"} · Issues write: ${
                policy.permissions.issuesWrite ? "yes" : "no"
              }`
            },
            {
              label: "Revision",
              value: policy.revision
                ? `${short(policy.revision.contentSha)} · schema ${policy.revision.schemaVersion ?? "—"} · commit ${short(policy.revision.commitSha)}`
                : "No revision"
            }
          ].map((row) => (
            <div key={row.label} className="flex items-baseline justify-between gap-6 py-2">
              <dt className="text-ink-muted">{row.label}</dt>
              <dd className="max-w-[66%] text-right text-ink-soft">{row.value}</dd>
            </div>
          ))}
        </dl>

        {policy.lastError ? (
          <p className="mt-3 text-xs leading-5 text-amber">{policy.lastError}</p>
        ) : null}

        {!policy.permissions.contentsRead ? (
          <p className="mt-3 text-2xs leading-5 text-ink-muted">
            <span className="font-medium text-amber">Contents: Read is missing.</span>{" "}
            The last known policy can still be inspected, but it cannot be
            refreshed from GitHub. Update the GitHub App installation permissions
            and refresh.
          </p>
        ) : null}

        {policy.validationErrors.length > 0 ? (
          <div className="mt-4 rounded-sm border border-rust/30 bg-rust-soft/40 px-3 py-2.5">
            <p className="text-xs font-medium text-rust">Validation errors</p>
            <ul className="mt-1 space-y-1 text-2xs leading-5 text-ink-soft">
              {policy.validationErrors.map((error) => (
                <li key={`${error.path}:${error.message}`}>
                  <span className="font-mono text-ink-muted">{error.path}</span>:{" "}
                  {error.message}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      <section aria-labelledby="policy-rules" className="mt-10">
        <SectionHeading
          id="policy-rules"
          title="Rules"
          aside={`${policy.rules.length} ${policy.rules.length === 1 ? "rule" : "rules"}`}
          description="Each rule is declarative. It can only reference supported intelligence conditions and registered action identifiers."
        />
        <div className="mt-2">
          <PolicyRules rules={policy.rules} status={policy.status} />
        </div>
      </section>

      <section aria-labelledby="policy-history" className="mt-10">
        <SectionHeading
          id="policy-history"
          title="Revisions"
          aside={`${policy.revisions.length} recent`}
          description="Policy revisions are immutable. An evaluation always references the exact revision that produced it."
        />
        {policy.revisions.length === 0 ? (
          <p className="mt-3 text-xs text-ink-muted">No revisions recorded.</p>
        ) : (
          <ul className="mt-2 divide-y divide-rule border-y border-rule text-xs">
            {policy.revisions.map((revision) => (
              <li
                key={revision.id}
                className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5"
              >
                <span className="font-mono text-2xs text-ink-soft">
                  {short(revision.contentSha, 12)}
                </span>
                <span className="text-2xs text-ink-muted">
                  {revision.status === "valid" ? "Valid" : "Invalid"} ·{" "}
                  {revision.mode ?? "no mode"} · {formatDateTime(revision.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <PolicyEvaluations page={evaluations} />

      {source ? (
        <details className="mt-8 border-t border-rule pt-3">
          <summary className="text-2xs font-medium text-ink-muted">
            {policySourceLabel}
          </summary>
          <pre className="mt-2 max-h-[420px] overflow-auto rounded-sm border border-rule bg-paper-sunk/50 p-3 text-2xs leading-5 text-ink-soft">
            <code>{source}</code>
          </pre>
        </details>
      ) : null}

      {policy.lastValidSource && policy.lastValidSource !== source ? (
        <details className="mt-3 border-t border-rule pt-3">
          <summary className="text-2xs font-medium text-ink-muted">
            Last valid policy source
          </summary>
          <pre className="mt-2 max-h-[420px] overflow-auto rounded-sm border border-rule bg-paper-sunk/50 p-3 text-2xs leading-5 text-ink-soft">
            <code>{policy.lastValidSource}</code>
          </pre>
        </details>
      ) : null}

      <p className="mt-8 border-t border-rule pt-4 text-2xs leading-5 text-ink-muted">
        Policy configuration is read from{" "}
        <span className="font-mono">.backtrack.yml</span> on the default branch.
        Stage 11 does not execute GitHub writes, automatically close or merge
        anything, or allow YAML to grant permissions.{" "}
        <Link
          href={route.settings(workspace.slug)}
          className="text-blue underline decoration-blue/25 underline-offset-2 hover:text-blue-deep"
        >
          Workspace settings
        </Link>
      </p>
    </>
  );
}

