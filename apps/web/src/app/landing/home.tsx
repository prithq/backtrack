import { Closing, Footer } from "./closing";
import { Policy, Trust } from "./policy";
import { Workflow, Intelligence } from "./demos";
import { Title, Panel } from "./elements";
import { Icon, type IconName } from "@/components/icons";
import { Art, Start } from "./elements";
import { Navigation } from "./menu";
import { sans, mono } from "./fonts";
import path from "./path.webp";
import "./landing.css";

const items: [IconName, string, string, string][] = [
  ["pulls", "Fix cache invalidation", "core #248", "Awaiting review"],
  ["issues", "Export fails on retry", "cli #132", "Possible duplicate"],
  ["alert", "Update config parser", "core #224", "Changes requested"],
  ["autopilot", "Crash on startup", "cli #86", "Suggest needs-info"],
];
function Hero() {
  return (
    <>
      <header className="intro">
        <span className="tag">Built for open source</span>
        <h1>
          Less maintenance.
          <br />
          More maintaining.
        </h1>
        <p>
          A calmer way to manage open-source projects. Less noise, clearer
          priorities, and automation you control.
        </p>
        <div>
          <Start>Connect GitHub</Start>
          <a className="secondary" href="#product">
            Explore Backtrack
          </a>
        </div>
      </header>
      <div className="art sky">
        <Art src={path} hero />
        <div className="sheet inbox">
          <div>
            <Icon name="inbox" />
            Maintenance inbox <small>Sample project</small>
          </div>
          {items.map(([icon, name, id, signal]) => (
            <div key={id}>
              <Icon name={icon} />
              <span>
                {name} <small>{id}</small>
              </span>
              <em>{signal}</em>
            </div>
          ))}
          <p>
            <Icon name="clock" size={15} /> #248 has waited 4 days for a first
            review.
          </p>
        </div>
      </div>
    </>
  );
}
export function Landing() {
  return (
    <div id="top" className={`landing ${sans.className} ${mono.variable}`}>
      <a className="sr-only focus:not-sr-only" href="#main">
        Skip to content
      </a>
      <Navigation />
      <main id="main">
        <Hero />
        <Capabilities />
        <Workflow />
        <Intelligence />
        <Policy />
        <Trust />
        <Closing />
      </main>
      <Footer />
    </div>
  );
}

const features = [
  [
    "Cut through the noise",
    "Bring issues, pull requests and review requests from your projects into one maintenance inbox.",
    "Today",
    "2 reviews · 3 issues",
  ],
  [
    "Understand what matters",
    "See who’s waiting, what changed and which events explain why an item needs attention.",
    "Review pending",
    "4 days without a review",
  ],
  [
    "Automate with confidence",
    "Define rules and preview their effects in Shadow Mode. Automated actions are planned.",
    "Shadow Mode",
    "1 suggestion · 0 changes",
  ],
];
function Capabilities() {
  return (
    <section id="product">
      <Title
        label="Capabilities"
        lead="Open source is complicated."
        end="Maintaining it shouldn’t be."
      />
      <div className="features">
        {features.map(([name, copy, label, value], i) => (
          <article className="art" key={name}>
            <Panel index={i} />
            <div className="sheet specimen">
              <Icon
                name={i === 0 ? "inbox" : i === 1 ? "clock" : "autopilot"}
              />
              {label}
              <small>{value}</small>
            </div>
            <div>
              <h3>{name}</h3>
              <p>{copy}</p>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
