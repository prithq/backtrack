import Link from "next/link";
import { listActivity } from "@/lib/api/queries";
import { route } from "@/lib/navigation";
import type { HealthRepositoryRef, Workspace } from "@/lib/api/types";

const date = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC"
});

export async function Activity({
  workspace,
  project
}: {
  workspace: Workspace;
  project?: HealthRepositoryRef;
}) {
  const page = project
    ? await listActivity(workspace.id, project.id, {
        limit: 100,
        offset: 0
      }).catch(() => null)
    : null;
  const end = new Date();
  end.setUTCHours(0, 0, 0, 0);
  const days = Array.from(
    { length: 30 },
    (_, i) => new Date(end.valueOf() - (29 - i) * 86400000)
  );
  const events =
    page?.items.filter((e) => Date.parse(e.occurredAt) >= days[0].valueOf()) ??
    [];
  const counts = days.map(
    (day) =>
      events.filter(
        (e) =>
          new Date(e.occurredAt).toISOString().slice(0, 10) ===
          day.toISOString().slice(0, 10)
      ).length
  );
  const peak = Math.max(1, ...counts);
  const totals = [
    ["Issues", events.filter((e) => e.kind.startsWith("issue_")).length],
    ["Pulls", events.filter((e) => e.kind.startsWith("pull_request_")).length],
    ["Reviews", events.filter((e) => e.kind === "review").length]
  ] as const;
  return (
    <section className="dash-card">
      <h2>Contribution activity</h2>
      {!project ? (
        <p>Connect a project to see activity.</p>
      ) : !page ? (
        <p>Activity unavailable.</p>
      ) : (
        <>
          <p>
            <Link
              className="hover:underline"
              href={
                route.activity(workspace.slug) +
                "?project=" +
                encodeURIComponent(project.id)
              }
            >
              {project.fullName} ↗
            </Link>{" "}
            · Last 30 days
          </p>
          {events.length ? (
            <>
              <figure aria-label="Daily synchronized events in UTC">
                <div className="dot-chart">
                  {counts.map((value, i) => (
                    <span
                      key={i}
                      title={date.format(days[i]) + ": " + value + " events"}
                    >
                      <i
                        style={{
                          height:
                            ((value
                              ? Math.max(1, Math.round((value / peak) * 12))
                              : 0) *
                              100) /
                              12 +
                            "%"
                        }}
                      />
                    </span>
                  ))}
                </div>
                <figcaption className="flex justify-between text-[11px] text-ink-muted">
                  {[0, 10, 20, 29].map((i) => (
                    <span key={i}>{date.format(days[i])}</span>
                  ))}
                </figcaption>
              </figure>
              <dl className="mt-4 grid grid-cols-3 divide-x divide-rule">
                {totals.map(([label, value]) => (
                  <div
                    className="flex flex-col-reverse px-2 first:pl-0"
                    key={label}
                  >
                    <dt className="text-xs text-ink-muted">{label}</dt>
                    <dd className="text-xl font-semibold">{value}</dd>
                  </div>
                ))}
              </dl>
              <details className="mt-2 text-xs text-ink-muted">
                <summary>Daily counts · {events.length} events</summary>
                <p>
                  UTC days. Bars include comments. Totals count events,
                  including opens and closures.
                </p>
                <table className="w-full">
                  <thead>
                    <tr>
                      <th>Day</th>
                      <th>Events</th>
                    </tr>
                  </thead>
                  <tbody>
                    {days.map((day, i) => (
                      <tr key={i}>
                        <th scope="row">{date.format(day)}</th>
                        <td className="text-center">{counts[i]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            </>
          ) : (
            <p className="py-8">No synchronized events in this period.</p>
          )}
          {page.hasMore && events.length === page.items.length && (
            <p className="text-xs">
              Limited to the latest {page.items.length} events.
            </p>
          )}
          {!project.isActive && <p>Sync paused. Showing recorded history.</p>}
        </>
      )}
    </section>
  );
}
