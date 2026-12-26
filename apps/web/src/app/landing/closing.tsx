import { Title, Art, Brand, Start } from "./elements";
import path from "./path.webp";

const repo = "https://github.com/prithq/backtrack";
const docs = repo + "/tree/main/docs";
const contribute = repo + "/blob/main/CONTRIBUTING.md";

const questions = [
  [
    "What is Backtrack?",
    "Backtrack brings GitHub issues and pull requests into one inbox. Start a focused session, review the evidence and decide which conversations need your time.",
  ],
  [
    "How does Backtrack connect to GitHub?",
    "Sign in or create an account, then choose a workspace. In Settings, install the GitHub App. A workspace owner or admin can activate the repositories you select.",
  ],
  [
    "Will Backtrack modify my repository?",
    "Only when you confirm a supported action and the app has permission. You can manage issue labels and assignments, or close and reopen issues and pull requests. Activity records the outcome. Deferring or dismissing an item stays private.",
  ],
  [
    "How does Shadow Mode work?",
    "Backtrack checks a policy against repository findings and records what it would suggest, the evidence and any safety blocks. The simulation never writes to GitHub.",
  ],
  [
    "Can I define my own maintenance policies?",
    "Yes. Add a .backtrack.yml file on your default branch. Grant the GitHub App read access to repository contents so Backtrack can sync the file. Inspect the rules and run a simulation in Autopilot.",
  ],
  [
    "Is Backtrack open source?",
    "The source is public on GitHub and contributions are welcome. The project hasn’t selected an open-source license yet.",
  ],
  [
    "How does Backtrack decide what needs attention?",
    "Rules use signals such as time spent waiting for review, changes requested and missing context. You can inspect the evidence behind each finding. Semantic duplicate detection is currently limited to sample data.",
  ],
];
export function Closing() {
  return (
    <>
      <section id="source">
        <Title
          label="Open source"
          lead="Built for the people"
          end="who keep open source moving."
        />
        <p>
          Backtrack is developed in public. See how a waiting state is
          calculated, report a confusing recommendation or help improve the
          rules.
        </p>
        <div>
          <a className="start" href={repo}>
            GitHub <span aria-hidden>↗</span>
          </a>
          <a href={docs}>Documentation</a>
          <a href={contribute}>Contribute</a>
        </div>
      </section>
      <section id="faq">
        <Title label="FAQ" lead="Common" end="questions." />
        {questions.map(([q, a], i) => (
          <details key={q} open={i === 0}>
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      </section>
      <section className="art final">
        <Art src={path} hero={false} />
        <div className="sheet">
          <Brand />
          <h2>Make room for meaningful work.</h2>
          <p>Give your project the attention it deserves.</p>
          <Start />
        </div>
      </section>
    </>
  );
}
export function Footer() {
  return (
    <footer>
      <div>
        <Brand />
        <p>Built for the people who keep open source moving.</p>
      </div>
      <div>
        <b>Product</b>
        <a href="#product">Features</a>
        <a href="#workflow">How it works</a>
        <a href={docs}>Documentation</a>
      </div>
      <div>
        <b>Community</b>
        <a href={repo}>GitHub</a>
        <a href={contribute}>Contribute</a>
        <a href={repo + "/issues"}>Report an issue</a>
      </div>
      <aside>
        © {new Date().getFullYear()} Backtrack
        <span>Built in public for open source.</span>
      </aside>
    </footer>
  );
}
