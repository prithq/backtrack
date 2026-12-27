import { Icon, type IconName } from "@/components/icons";

interface Metric {
  label: string;
  value: number | null;
  icon: IconName;
  detail?: string;
}

export function MetricGrid({ metrics }: { metrics: Metric[] }) {
  return (
    <div className="metric-landscape mt-6 overflow-hidden rounded-[16px] bg-paper-inset px-3 py-6 sm:px-[5%] sm:py-8">
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-rule shadow-overlay outline-4 outline-white/35 md:grid-cols-4">
        {metrics.map(({ label, value, icon, detail }) => (
          <div key={label} className="flex min-w-0 flex-col bg-paper p-3 sm:p-4">
            <dt className="flex min-h-10 items-start gap-2 text-xs font-medium text-ink-muted">
              <Icon name={icon} size={16} className="mt-0.5 hidden shrink-0 text-ink sm:block" />
              {label}
            </dt>
            <dd className="mt-1 border-t border-rule pt-2">
              <span className="text-[32px] font-[530] leading-none tracking-[-0.055em] tabular sm:text-[38px]">
                {value?.toLocaleString("en-US") ?? "—"}
              </span>
              {detail && <span className="mt-2 block text-xs text-ink-muted">{detail}</span>}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
