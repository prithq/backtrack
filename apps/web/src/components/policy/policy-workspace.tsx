import Link from "next/link";


import { Icon } from "@/components/icons";
import { PolicyControls } from "@/components/policy/policy-controls";
import { PolicyEvaluations } from "@/components/policy/policy-evaluations";
import { PolicyRules } from "@/components/policy/policy-rules";
import { MetaItem, PageHeader } from "@/components/shell/page-header";
import { Tabs } from "@/components/shell/tabs";

import { SectionHeading } from "@/components/ui/section-heading";
import { Status } from "@/components/ui/tag";
import {

  getPolicyEvaluations,
  getRepositoryPolicy
} from "@/lib/api/queries";
import type { PolicyStatus, Workspace, Repository } from "@/lib/api/types";
import { canManageWorkspace } from "@/lib/auth";
import { formatDateTime, formatRelativeTime } from "@/lib/dates";
import { repositoryTabs, route } from "@/lib/navigation";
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

export async function PolicyWorkspace({workspace,repository,projects,offset}:{
  workspace:Workspace;
  repository:Repository;
  projects?:Repository[];
  offset?:string;
}) {
  const start=Math.min(1000,Math.max(0,parseInt(offset??"0",10)||0));
  const base=projects?route.autopilot(workspace.slug)+"?project="+encodeURIComponent(repository.id)+"&":route.repoPolicy(workspace.slug,repository.name)+"?";
  const [policy, evaluations] = await Promise.all([
    getRepositoryPolicy(workspace.id, repository.id),
    getPolicyEvaluations(workspace.id, repository.id, { limit: 20, offset:start }).catch(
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
        breadcrumbs={projects?[]:[
          { label: workspace.name, href: route.workspace(workspace.slug) },
          { label: "Projects", href: route.repositories(workspace.slug) },
          { label: repository.name, href: route.repository(workspace.slug, repository.name) },
          { label: "Policy" }
        ]}
        title={projects?"Autopilot":repository.fullName}
        description="Shadow mode only. Simulations show what your rules would recommend without changing GitHub."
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
          {projects ? <form action={route.autopilot(workspace.slug)} className="flex gap-2">
            <select name="project" className="field min-w-0 max-w-xs" aria-label="Project" defaultValue={repository.id}>
              {projects.map(repo=><option key={repo.id} value={repo.id}>{repo.fullName}</option>)}
            </select>
            <button className="shrink-0 rounded-sm border border-rule bg-paper px-4 text-sm">Inspect policy</button>
          </form> : <Tabs
            items={repositoryTabs(workspace.slug, repository.name)}
            label={`${repository.name} sections`}
          />}
        </div>
      </PageHeader>

      <div className="mt-5 rounded-lg border border-rule bg-paper p-5">
        <h2 className="font-semibold">{repository.fullName} / .backtrack.yml</h2>
        <p className="mt-1 text-sm text-ink-muted">Edit this file on the default branch to configure suggestions. Refresh after changes. <a className="underline" href={repository.htmlUrl} target="_blank" rel="noreferrer">Open in GitHub</a></p>
        {policy.stale && <p className="mt-2 text-sm text-amber">The policy is stale. Refresh before relying on it.</p>}
        <details className="mt-3" open={policy.status!=="valid" || !policy.permissions.contentsRead}>
          <summary className="text-sm font-medium">Permissions, validation and source ↓</summary>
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
              value: !policy.lastSyncedAt ? "Not read yet" : policy.stale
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

      </details>
      <details className="mt-3">
        <summary className="text-sm font-medium">Rules ({policy.rules.length}) and revisions ↓</summary>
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

      </details>
      </div>
      <PolicyEvaluations page={evaluations}/>
      {evaluations && <div className="mt-4 flex flex-wrap gap-5 text-sm underline">
        {start>0 && <Link href={base+"offset="+Math.max(0,start-20)}>Newer evaluations</Link>}
        {evaluations.hasMore && start<1000 && <Link href={base+"offset="+Math.min(1000,start+20)}>Older evaluations</Link>}
      </div>}
      <Link className="mt-8 block text-sm underline" href={route.settings(workspace.slug)}>Installation settings</Link>
    </>
  );
}
