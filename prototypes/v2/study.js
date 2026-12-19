const studies = {
  A: "Daily Briefing",
  B: "Minimal Inbox",
  C: "Guided Maintenance",
};
const projects = ["orbit/core", "orbit/docs", "orbit/cli"];
const items = [
  [
    0,
    "pull",
    482,
    "Fix retries on dropped connections",
    "Open for 21 days and ready for review.",
    "This pull request is open and out of draft. It passed the 14-day review threshold.",
  ],
  [
    1,
    "issue",
    136,
    "Broken links in the migration guide",
    "Open for 16 days without an owner.",
    "Opened December 3. No assignee recorded.",
  ],
  [
    2,
    "pull",
    217,
    "Support custom output paths",
    "Open for 10 days and ready for review.",
    "This pull request is open and out of draft. It passed the 7-day review threshold.",
  ],
  [
    0,
    "issue",
    469,
    "Timeout when importing large files",
    "No activity for 64 days.",
    "Last updated October 16. The issue is still open.",
  ],
];
const paths = {
  Today: "M4 5h16v16H4z M8 3v4m8-4v4M4 10h16M8 15h3",
  Projects: "M3 6q0-2 2-2h5l2 3h7q2 0 2 2v9q0 2-2 2H5q-2 0-2-2z",
  Autopilot: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M16 8l-3 5-5 3 3-5z",
  Activity: "M2 12h5l3-9 4 18 3-9h5",
  Settings:
    "M3 7h5m4 0h9M3 17h9m4 0h5M12 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0m4 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  pull: "M6 8v8M4 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0M4 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0M16 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0M18 16V9q0-3-3-3h-3m3-3-3 3 3 3",
  issue:
    "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M11 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0",
  next: "M9 6l6 6-6 6",
  arrow: "M4 12h16m-7-7 7 7-7 7",
  out: "M6 18 18 6M7 6h11v11",
  done: "M4 12l5 5L20 6",
  down: "M6 9l6 6 6-6",
  back: "M20 12H4m7-7-7 7 7 7",
  menu: "M3 6h18M3 12h18M3 18h18",
  mark: "M21 5H10a7 7 0 0 0 0 14h10m-5-5 5 5-5 5M21 12H10",
};
const icon = (key) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[key]}"/></svg>`;
const btn = (id, label, style = "") =>
  `<button data-id="${id}" class="${style}">${label}</button>`;
const brand = `<strong>${icon("mark")}Backtrack</strong>`;
const app = document.querySelector("#app");
const [mode, state] = location.search.slice(1).split("-");
let page = state === "projects" ? "Projects" : "Today";
let scope = state === "solo" ? 1 : -1;
let active = state === "empty" ? [] : items.slice();
let queue = [],
  position = 0,
  expanded = -1,
  ended = false;
const scoped = () => active.filter((x) => scope < 0 || x[0] === scope);
const count = (n) => (n === 1 ? "1 item" : n + " items");
const heading = (title, right = "") =>
  `<div class="line"><h1>${title}</h1>${right}</div>`;
function gallery() {
  return `<main>${brand}<h1>Three ways to start the day</h1><p>Interactive studies with synthetic data. Decisions reset on reload.</p>${Object.entries(
    studies,
  )
    .map(
      ([key, name]) =>
        `<section><h2>${key} · ${name}</h2><div class="actions">${["today", "solo", "empty", "review", "projects"].map((s) => `<a href="?${key}-${s}">${s}</a>`).join("")}</div></section>`,
    )
    .join("")}<a href="screens/index.html">Compare rendered screens</a></main>`;
}
function header() {
  const nav = ["Today", "Projects", "Autopilot", "Activity", "Settings"]
    .map((x) => btn(x, icon(x) + x, x === page ? "current" : ""))
    .join("");
  return `<header>${brand}<span class="workspace">Orbit</span><button data-id="menu" aria-expanded="false" aria-controls="links" class="mobile">${icon("menu")} Menu</button><nav id="links">${nav}</nav></header>`;
}
function row(item, i) {
  const [repo, kind, , title, reason] = item;
  return `<article>${btn("item" + i, `${icon(kind)}<span><b>${title}</b><small>${projects[repo]} <i>·</i> ${reason}</small></span>${icon(mode === "B" ? "down" : "next")}`, "row")}${expanded === i ? detail(item, true) : ""}</article>`;
}
function detail(item, inline = false) {
  const [repo, kind, num, title, reason, fact] = item;
  const context = `<div class="context">${icon(kind)}${projects[repo]} / ${kind === "pull" ? "Pull request" : "Issue"} #${num}</div>`;
  return `<section class="detail">${context}${inline ? "" : `<h1>${title}</h1><p>${reason}</p>`}
    <details ${state === "review" ? "open" : ""}><summary>View evidence</summary><p>${fact}</p></details>
    <div class="actions">${btn("github", "Open in GitHub" + icon("out"), "primary")}${btn("later", "Defer until tomorrow")}${btn("dismiss", "Dismiss", "plain")}${btn("skip", "Skip" + icon("arrow"), "plain")}</div>
    <small>Defer and dismiss affect only your list. Skip keeps this item active.</small></section>`;
}
function begin(i = 0) {
  const list = scoped();
  queue = list.slice(i).concat(list.slice(0, i));
  position = 0;
  ended = false;
}
function today() {
  const list = scoped();
  const filter = scope < 0 ? "" : btn("all", projects[scope] + " ×");
  if (!list.length || ended)
    return (
      heading("Today", filter) +
      `<section class="empty">${icon("done")}<h2>${list.length ? "End of review" : "Nothing needs your attention"}</h2><p>${list.length ? count(list.length) + " still active. Skipping leaves work in Today." : "No active items " + (scope < 0 ? "across your projects." : "in this project.")}</p>${list.length ? btn("list", "Return to list") : btn("Projects", "Explore projects")}</section>`
    );
  if (queue.length) {
    return `<div class="line">${mode === "C" ? "<h2>Today</h2>" : btn("list", icon("back") + "Today", "plain")}<span>Item ${position + 1} of ${queue.length}</span></div>
    <div class="progress">${queue.map((_, i) => `<div class="${i <= position ? "ink" : ""}"></div>`).join("")}</div>${detail(queue[position])}${mode === "C" ? btn("list", "See all items", "plain") : ""}`;
  }
  const brief = mode === "A";
  return `${heading("Today", filter)}
    ${brief ? `<div class="intro"><p>${count(list.length)} to review in ${new Set(list.map((x) => x[0])).size === 1 ? "one project" : new Set(list.map((x) => x[0])).size + " projects"}.</p>${btn("start", "Start review" + icon("arrow"), "primary")}</div>` : ""}
    <div class="list">${list.map(row).join("")}</div>`;
}
function content() {
  if (page === "Today") return today();
  if (page === "Projects")
    return (
      heading(page) +
      '<p>Choose a project to focus your review.</p><div class="list">' +
      projects
        .map((name, i) =>
          btn(
            "repo" + i,
            icon("Projects") +
              "<b>" +
              name +
              "</b><span>" +
              count(active.filter((x) => x[0] === i).length) +
              "</span>" +
              icon("next"),
            "row",
          ),
        )
        .join("") +
      "</div>"
    );
  const info = {
    Autopilot: [
      "Shadow mode only",
      "Rules simulate recommendations. No changes are made to GitHub.",
      "orbit/core · Policy",
      "A rule suggests adding a label when context is missing. Execution is disabled.",
    ],
    Activity: [
      "Action history",
      "Check the outcome of confirmed actions.",
      "orbit/core · Issue #458",
      "Sam added the documentation label. The action succeeded.",
    ],
    Settings: [
      "Workspace settings",
      "Orbit",
      "GitHub connection",
      "Three repositories connected. Installation access is managed by workspace administrators.",
    ],
  }[page];
  return (
    heading(page) +
    "<h2>" +
    info[0] +
    "</h2><p>" +
    info[1] +
    "</p><details><summary>" +
    info[2] +
    "</summary><p>" +
    info[3] +
    "</p></details>"
  );
}
function render(focus) {
  document.body.className = mode in studies ? mode : "gallery";
  app.innerHTML =
    mode in studies
      ? `${header()}<main tabindex="-1" class="${queue.length ? "focus" : ""}">${content()}</main><footer><a href="index.html">${mode} · ${studies[mode]}</a> / Sample data</footer>`
      : gallery();
  document
    .querySelectorAll(".B article button.row")
    .forEach((b, i) => b.setAttribute("aria-expanded", i === expanded));
  if (focus)
    (
      document.querySelector('[data-id="' + focus + '"]') ||
      document.querySelector("main")
    ).focus();
}
function reset() {
  expanded = -1;
  ended = false;
  queue = [];
  if (page === "Today" && mode === "C") begin();
}
app.onclick = (e) => {
  const id = e.target.closest("button")?.dataset.id;
  if (!id) return;
  if (id === "menu") {
    e.target
      .closest("button")
      .setAttribute(
        "aria-expanded",
        document.querySelector("nav").classList.toggle("open"),
      );
    return;
  }
  if (id === "github") return document.querySelector("dialog").showModal();
  if (id === "start") begin();
  else if (id.startsWith("item")) {
    const i = Number(id.slice(4));
    if (mode === "B") {
      expanded = expanded === i ? -1 : i;
      return render(id);
    }
    begin(i);
  } else if (["skip", "later", "dismiss"].includes(id)) {
    const item = expanded < 0 ? queue[position] : scoped()[expanded];
    if (id !== "skip") active = active.filter((x) => x !== item);
    if (expanded >= 0) {
      const next = expanded + (id === "skip" ? 1 : 0);
      expanded = -1;
      return render("item" + next);
    }
    if (++position === queue.length) {
      queue = [];
      ended = true;
    }
  } else if (id === "list") {
    queue = [];
    ended = false;
  } else {
    scope = id.startsWith("repo") ? Number(id.slice(4)) : -1;
    page = scope >= 0 || id === "all" ? "Today" : id;
    reset();
  }
  render("main");
};
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && document.querySelector("nav.open")) {
    document.querySelector(".mobile").click();
    document.querySelector(".mobile").focus();
  }
});
reset();
if (state === "review") {
  if (mode === "B") expanded = 0;
  else begin();
}
render();
