import { Icon, type IconName } from "@/components/icons";

interface Metric {
  label: string;
  value: number | null;
  icon: IconName;
  detail?: string;
  tone: "blue" | "green" | "orange" | "violet";
}

const tones = {
  blue: "text-[#3369dc]",
  green: "text-[#10836b]",
  orange: "text-[#cc611f]",
  violet: "text-[#7854b6]"
};

export function MetricGrid({ metrics }: { metrics: Metric[] }) {
  return (
    <dl className="mt-6 grid grid-cols-2 gap-3 xl:grid-cols-4">
      {metrics.map(({ label, value, icon, detail, tone }) => (
        <div
          key={label}
          className="metric relative rounded-lg border border-rule bg-paper p-3 sm:p-5"
        >
          <dt className="relative flex min-h-10 sm:min-h-0 items-start justify-between gap-1 text-xs font-medium text-ink-muted sm:text-sm">
            {label}
            <Icon name={icon} size={19} className={`shrink-0 ${tones[tone]}`} />
          </dt>
          <dd className="mt-2 sm:mt-4">
            <span className="font-display text-[34px] leading-none tracking-[-0.045em] tabular sm:text-[42px]">
              {value?.toLocaleString("en-US") ?? "—"}
            </span>
            {detail && (
              <span className="mt-1 block text-xs text-ink-muted">
                {detail}
              </span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
