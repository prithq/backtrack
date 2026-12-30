"use client";
import { useState } from "react";
import { Icon } from "@/components/icons";
import { Title, Panel } from "./elements";

const steps = [
  [
    "Connect your repositories.",
    "Install the GitHub App and activate the projects you want to follow.",
    "Connected projects",
    "orchard/core",
    "orchard/cli",
  ],
  [
    "See what needs attention.",
    "Open the Inbox to find the conversations waiting on you across projects.",
    "Inbox · orchard/core",
    "Fix cache invalidation",
    "Waiting 4 days for review",
  ],
  [
    "Decide what happens next.",
    "Open the pull request on GitHub or defer it privately until you have time.",
    "Personal decision",
    "Deferred until tomorrow",
    "No change on GitHub",
  ],
];
export function Workflow() {
  const [step, set] = useState(0);
  const [, , label, title, detail] = steps[step];
  return (
    <section id="workflow">
      <Title
        label="How it works"
        lead="From repository chaos"
        end="to a ten-minute routine."
      />
      <div className="split">
        <div className="steps">
          {steps.map(([name, copy], i) => (
            <button key={name} aria-pressed={step === i} onClick={() => set(i)}>
              <small>0{i + 1}</small>
              <span>{name}</span>
              <p>{copy}</p>
            </button>
          ))}
        </div>
        <div className="art example" aria-live="polite">
          {steps.map(([name], i) => (
            <div key={name} className="layer" data-active={step === i}>
              <Panel index={i} />
            </div>
          ))}
          <div className="sheet" key={step}>
            <small>Example / {label}</small>
            <h3>{title}</h3>
            <p>
              <Icon name={step === 1 ? "clock" : "check"} />
              {detail}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

export function Intelligence() {
  const [complete, set] = useState(false);
  return (
    <section className="reading">
      <Title
        label="Intelligence"
        lead="Not just another notification."
        end="A reason to pay attention."
      />
      <div className="report">
        <div>
          <small>Example issue · cli #86</small>
          <h3>Crash on startup</h3>
          <p>“The CLI crashes after I install the latest update.”</p>
          {complete && (
            <p>
              “To reproduce, run <code>orchard init</code> in an empty folder,
              then run <code>orchard start</code>.”
            </p>
          )}
          <button className="secondary" onClick={() => set(!complete)}>
            {complete ? "Remove steps" : "Add reproduction steps"}{" "}
            <span aria-hidden>{complete ? "−" : "+"}</span>
          </button>
        </div>
        <div aria-live="polite">
          <div key={String(complete)}>
            <small>
              {complete ? "Rule cleared" : "High confidence · Description scan"}
            </small>
            <h3>
              {complete ? "Steps provided" : "Missing reproduction steps"}
            </h3>
            <p>
              {complete
                ? "The updated description includes a “To reproduce” section. The check can’t tell whether the steps work."
                : "This issue is marked as a bug. Its description has no numbered steps, reproduction heading or “to reproduce” phrase."}
            </p>
            <b>
              {complete
                ? "Try the reported commands."
                : "Ask for a minimal example."}
            </b>
          </div>
        </div>
      </div>
    </section>
  );
}
