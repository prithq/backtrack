import type { ReactNode } from "react";

/**
 * Every chart has a real table beside it. This is not a fallback bolted on at
 * the end; it is the same data in the form a screen reader and a keyboard user
 * can navigate.
 */
export function DataTableToggle({
  summary = "View data table",
  columns,
  rows,
  caption
}: {
  summary?: string;
  columns: string[];
  rows: ReactNode[][];
  caption: string;
}) {
  return (
    <details className="group mt-5 border-t border-rule pt-3">
      <summary className="inline-flex items-center gap-2 rounded-xs text-xs text-ink-soft transition-colors hover:text-ink">
        <span
          className="inline-block size-1.5 border border-ink-muted transition-transform group-open:rotate-45"
          aria-hidden="true"
        />
        {summary}
      </summary>
      <div className="mt-3 min-w-0 overflow-x-auto">
        <table className="w-full min-w-[420px] border-collapse text-left text-xs">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-b border-rule">
              {columns.map((column, index) => (
                <th
                  key={column}
                  scope="col"
                  className={`py-2 pr-4 font-medium text-ink-muted ${index > 0 ? "text-right" : ""}`}
                >
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr key={rowIndex} className="border-b border-rule/70 last:border-0">
                {row.map((cell, cellIndex) => (
                  <td
                    key={cellIndex}
                    className={`py-2 pr-4 text-ink-soft ${cellIndex > 0 ? "text-right tabular" : ""}`}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
