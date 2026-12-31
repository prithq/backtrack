import { IntelligenceSettings } from "@/components/settings/ai-settings";
import type { Metadata } from "next";

import { Icon } from "@/components/icons";
import { MetaItem, PageHeader } from "@/components/shell/page-header";
import {
  ConnectInstallationButton,
  DisconnectInstallationButton,
  ReconcileInstallationButton
} from "@/components/settings/installation-controls";
import { RepositoryAccess } from "@/components/settings/repository-access";
import { NotificationPreferences } from "@/components/settings/notification-preferences";
import { ButtonLink } from "@/components/ui/button";
import { route } from "@/lib/navigation";
import { SectionHeading } from "@/components/ui/section-heading";
import { StatePanel } from "@/components/ui/state-panel";
import { Tag } from "@/components/ui/tag";
import {
  getInstallationReconciliation,
  getOrganizationMembers,
  listInstallations,
  listRepositories
} from "@/lib/api/queries";
import { canManageWorkspace } from "@/lib/auth";
import { formatDate } from "@/lib/dates";
import { resolveWorkspace } from "@/lib/workspace";

type Params = { workspace: string };

export const metadata: Metadata = { title: "Settings" };

const statusTone = {
  ACTIVE: "green",
  SUSPENDED: "amber",
  DELETED: "neutral"
} as const;

export default async function SettingsPage({ params }: { params: Promise<Params> }) {
  const { workspace: slug } = await params;
  const workspace = await resolveWorkspace(slug);
  const [installations, repositories, organization] = await Promise.all([
    listInstallations(workspace.id),
    listRepositories(workspace.id),
    getOrganizationMembers(workspace.id)
  ]);
  const canManage = canManageWorkspace(workspace.memberRole);
  const reports = await Promise.all(
    installations.filter((installation) => installation.verified).map((installation) =>
      getInstallationReconciliation(workspace.id, installation.id).catch(() => null)
    )
  );
  const reportByInstallation = new Map(
    reports
      .filter((report): report is NonNullable<typeof report> => report !== null)
      .map((report) => [report.installation.id, report])
  );

  return (
    <>
      <PageHeader
        breadcrumbs={[
          { label: workspace.name, href: `/${workspace.slug}` },
          { label: "Settings" }
        ]}
        title="Settings"
        description="Manage connections, project access and personal preferences."
        actions={<ButtonLink href={route.savedViews(slug)}>Manage saved views</ButtonLink>}
        meta={
          <>
            <MetaItem>{workspace.memberRole ?? "member"}</MetaItem>
            <MetaItem>{workspace.slug}</MetaItem>
            <MetaItem>
              {repositories.length}{" "}
              {repositories.length === 1 ? "repository" : "repositories"}
            </MetaItem>
          </>
        }
      />

      <section aria-labelledby="installation-heading" className="mt-10">
        <SectionHeading
          id="installation-heading"
          title="GitHub App installation"
          description="The app grants read access to the repositories a workspace chooses. It is separate from the GitHub account used to sign in."
        />

        <div className="mt-5">
          {installations.length === 0 ? (
            <StatePanel
              title="No installation connected"
              description="Install the Backtrack GitHub App on the organisation or account that owns the repositories. You will return here after GitHub confirms the installation."
              action={
                canManage ? (
                  <ConnectInstallationButton organizationId={workspace.id} />
                ) : (
                  <p className="text-xs text-ink-muted">
                    Ask a workspace owner or admin to install the app.
                  </p>
                )
              }
              detail="The installation callback is verified with GitHub before any repository row is written."
            />
          ) : (
            <div className="space-y-3">
              {installations.map((installation) => {
                const report = reportByInstallation.get(installation.id);
                return (
                  <div
                    key={installation.id}
                    className="rounded-lg border border-rule bg-paper p-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div className="flex min-w-0 flex-wrap items-center gap-3">
                        <span className="grid size-8 place-items-center rounded-sm border border-rule bg-paper-sunk text-ink-muted">
                          <Icon name="repositories" size={16} />
                        </span>
                        <div>
                          <p className="text-xs font-semibold text-ink">
                            {installation.accountLogin}
                          </p>
                          <p className="mt-0.5 text-2xs text-ink-muted">
                            {installation.accountType === "ORGANIZATION"
                              ? "Organisation installation"
                              : "User installation"}{" "}
                            · connected {formatDate(installation.createdAt)}
                          </p>
                        </div>
                      </div>
                      <div className="flex min-w-0 flex-wrap items-center gap-4">
                        {!installation.verified && canManage ? (
                          <ConnectInstallationButton organizationId={workspace.id} installationId={installation.id} />
                        ) : null}
                        <Tag tone={installation.verified ? statusTone[installation.status] : "neutral"}>
                          {!installation.verified ? "Verification required" : installation.status === "ACTIVE"
                            ? "Active"
                            : installation.status === "SUSPENDED"
                              ? "Suspended"
                              : "Removed"}
                        </Tag>
                        {canManage ? (
                          <DisconnectInstallationButton
                            organizationId={workspace.id}
                            installationId={installation.id}
                            accountLogin={installation.accountLogin}
                          />
                        ) : null}
                      </div>
                    </div>

                    {!installation.verified ? (
                      <p className="mt-3 text-xs leading-5 text-ink-soft">
                        Repository data is hidden. Verify as the GitHub account owner or an organisation owner to restore access.
                      </p>
                    ) : null}
                    <details className="mt-3"><summary className="text-sm font-medium">Installation access and reconciliation ↓</summary>
                    {report ? (
                      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-rule pt-3 text-2xs text-ink-muted">
                        <span>
                          {report.summary.repositories}{" "}
                          {report.summary.repositories === 1 ? "repository" : "repositories"}{" "}
                          · {report.summary.active} active
                        </span>
                        <span>{report.summary.metadataStale} stale metadata</span>
                        <span>
                          {report.summary.initialSyncIncomplete} incomplete initial sync
                        </span>
                        <span>
                          Recommended:{" "}
                          <span className="font-medium text-ink-soft">
                            {report.recommendedAction}
                          </span>
                        </span>
                        {canManage && installation.status === "ACTIVE" ? (
                          <span className="ml-auto">
                            <ReconcileInstallationButton
                              organizationId={workspace.id}
                              installationId={installation.id}
                            />
                          </span>
                        ) : null}
                      </div>
                    ) : canManage && installation.verified && installation.status === "ACTIVE" ? (
                      <div className="mt-3 border-t border-rule pt-3">
                        <ReconcileInstallationButton
                          organizationId={workspace.id}
                          installationId={installation.id}
                        />
                      </div>
                    ) : null}
                    </details>
                  </div>
                );
              })}

              {canManage ? (
                <div className="pt-1">
                  <ConnectInstallationButton organizationId={workspace.id} />
                </div>
              ) : null}
            </div>
          )}
        </div>
      </section>

      <section aria-labelledby="access-heading" className="mt-8">
        <SectionHeading
          id="access-heading"
          title="Repository synchronization"
          description="Activate a project to collect data. Sync requests an update. Pausing keeps the existing history."
        />
        <div className="mt-5">
          {repositories.length === 0 && installations.some((item) => !item.verified) ? (
            <p className="text-xs text-ink-soft">Verify your GitHub installation to see its repositories.</p>
          ) : (
          <RepositoryAccess
            organizationId={workspace.id}
            workspaceSlug={workspace.slug}
            repositories={repositories}
            canManage={canManage}
          />
          )}
        </div>
      </section>

      <IntelligenceSettings key={workspace.id} organizationId={workspace.id} canManage={canManage} />

      <section aria-labelledby="notifications-heading" id="notifications" className="mt-8 scroll-mt-20">
        <SectionHeading
          id="notifications-heading"
          title="Notifications"
          description="Choose which updates to receive in this workspace."
        />
        <div className="mt-5">
          <NotificationPreferences organizationId={workspace.id} />
        </div>
      </section>

      <section aria-labelledby="members-heading" className="mt-8">
        <SectionHeading
          id="members-heading"
          title="Members and roles"
          description="Owners and administrators can manage installation access."
        />
        <div className="mt-5">
          {organization?.members && organization.members.length > 0 ? (
            <ul className="divide-y divide-rule border-y border-rule">
              {organization.members.map((member) => (
                <li
                  key={member.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-3">
                    <span className="grid size-7 place-items-center rounded-full border border-rule bg-paper-sunk text-xs font-semibold text-ink-soft">
                      {(member.user?.name ?? member.userId).slice(0, 2).toUpperCase()}
                    </span>
                    <div>
                      <p className="text-xs font-medium text-ink">
                        {member.user?.name ?? member.userId}
                      </p>
                      <p className="text-2xs text-ink-muted">{member.user?.email}</p>
                    </div>
                  </div>
                  <div className="flex min-w-0 flex-wrap items-center gap-3">
                    <Tag tone={member.role.includes("owner") ? "blue" : "neutral"}>
                      {member.role}
                    </Tag>
                    <span className="text-2xs text-ink-muted">
                      Joined {formatDate(member.createdAt)}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="border-y border-rule py-4 text-xs text-ink-muted">
              Member details are unavailable. Try signing in again.
            </p>
          )}
        </div>
      </section>

      <p className="my-6 text-sm text-ink-muted">Pausing a project or disconnecting an installation preserves stored history.</p>
    </>
  );
}
