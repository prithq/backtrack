import { Sparkline } from "@/components/charts/sparkline";
import type { Vital } from "@/lib/view";

const directionClass = {
  good: "text-green",
  bad: "text-amber",
  flat: "text-ink-muted"
} as const;

export function VitalStrip({ items }: { items: Vital[] }) {
  return (
    <dl className="grid grid-cols-2 overflow-hidden rounded-md border border-rule bg-paper lg:grid-cols-4">
      {items.map((item, index) => (
        <div
          key={item.key}
          className={`px-4 py-4 sm:px-5 ${
            index % 2 === 1 ? "border-l border-rule" : ""
          } ${index >= 2 ? "border-t border-rule lg:border-t-0" : ""} ${
            index > 0 ? "lg:border-l lg:border-rule" : ""
          }`}
        >
          <dt className="text-2xs text-ink-muted">{item.label}</dt>
          <dd>
            <div className="mt-1.5 flex items-end justify-between gap-3">
              <span className="text-2xl font-semibold leading-none tracking-[-0.03em] text-ink tabular">
                {item.value}
              </span>
              <Sparkline
                values={item.spark}
                direction={item.direction}
                width={56}
                height={20}
                className="mb-0.5 shrink-0 opacity-90"
              />
            </div>
            <p className="mt-2 text-2xs">
              <span className={`font-medium tabular ${directionClass[item.direction]}`}>
                {item.change}
              </span>{" "}
              <span className="text-ink-muted">{item.note}</span>
            </p>
          </dd>
        </div>
      ))}
    </dl>
  );
}
