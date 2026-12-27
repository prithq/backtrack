import { Icon, type IconName } from "@/components/icons";

interface Metric {
  label: string;
  value: number | null;
  icon: IconName;
  detail?: string;
}

export function MetricGrid({ metrics }: { metrics: Metric[] }) {
  return (
    <div className="metrics">
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {metrics.map(({ label, value, icon, detail }) => (
          <div
            key={label}
            className="flex min-w-0 flex-col rounded-lg border border-rule bg-paper p-3 lg:p-4"
          >
            <dt className="flex min-h-10 items-start gap-2 text-xs font-semibold text-ink">
              <Icon
                name={icon}
                size={16}
                className="mt-0.5 hidden shrink-0 text-ink sm:block"
              />
              {label}
            </dt>
            <dd className="mt-1">
              <span className="font-display text-[32px] font-semibold leading-none tracking-[-0.055em] tabular sm:text-[38px]">
                {value?.toLocaleString("en-US") ?? "—"}
              </span>
              {detail && (
                <span className="mt-2 block text-xs text-ink-muted">
                  {detail}
                </span>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
