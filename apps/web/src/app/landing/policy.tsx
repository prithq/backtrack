"use client";
import { useState } from "react";
import { Title, Panel } from "./elements";

const policy = `version: 1
mode: shadow
defaults:
  trust: observe
rules:
  - id: incomplete-bug
    description: Flag incomplete bugs
    when:
      intelligence:
        type: contribution_quality
        finding: missing_reproduction_steps
    trust: suggest
    action:
      type: issue.add_label
      label: needs-info`;

export function Policy() {
  const [matched, set] = useState(true);
  return (
    <section>
      <Title
        label="Your repository. Your rules."
        lead="Define the boundaries."
        end="See what happens before it happens."
      />
      <div className="split policy">
        <div className="code">
          <code>.backtrack.yml</code>
          <pre>
            {policy.split("\n").map((line) => (
              <span key={line} data-match={matched && line.includes("label:")}>
                {line}
                {"\n"}
              </span>
            ))}
          </pre>
        </div>
        <div className="art">
          <Panel index={2} />
          <div className="sheet">
            <small>Shadow Mode / cli #86</small>
            <h3>Crash on startup</h3>
            <button aria-pressed={matched} onClick={() => set(!matched)}>
              Missing reproduction steps
            </button>
            <div aria-live="polite">
              <p key={String(matched)}>
                {matched
                  ? "Rule matched. Suggest adding the needs-info label."
                  : "Steps supplied. This rule makes no suggestion."}
              </p>
            </div>
            <small>Simulation only · No GitHub changes</small>
          </div>
        </div>
      </div>
    </section>
  );
}

const levels = [
  ["Observe", "Record matches so you can see how often a rule applies."],
  [
    "Suggest",
    "Preview an action and the evidence behind it. You decide whether to act.",
  ],
  [
    "Act with undo",
    "Allow a rule to take an eligible action only when a safe reversal is available.",
  ],
  [
    "Act",
    "Let a rule carry out an explicitly permitted action within repository safeguards.",
  ],
];
export function Trust() {
  const [level, set] = useState(1);
  return (
    <section className="trust">
      <Title
        label="Trust by design"
        lead="Automation that earns"
        end="your trust."
      />
      <div className="scale">
        {levels.map(([name], i) => (
          <button key={name} aria-pressed={level === i} onClick={() => set(i)}>
            <span aria-hidden>
              {Array.from({ length: 12 }, (_, j) => (
                <i
                  key={j}
                  data-lit={i <= level}
                  style={{ height: 12 + (i * 12 + j) * 1.6 }}
                />
              ))}
            </span>
            {name}
            <small>{i < 2 ? "Available" : "Planned"}</small>
          </button>
        ))}
      </div>
      <div aria-live="polite">
        <p key={level}>{levels[level][1]}</p>
      </div>
      <small>Today, all policy evaluations stop at a suggestion.</small>
    </section>
  );
}
