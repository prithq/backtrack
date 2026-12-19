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
Object.assign(paths, {
  Contributions:
    "M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0M16 4q6 3 0 7m1 4q5 0 5 6",
  bell: "M4 17h16l-2-4V9a6 6 0 0 0-12 0v4zM10 20q2 3 4 0",
  more: "M5 12h.5M12 12h.5M19 12h.5",
  close: "M6 6l12 12M6 18 18 6",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 6v6l4 2",
  saved: "M6 4h12v17l-6-4-6 4z",
  repo: "M6 3h13v18H6a2 2 0 0 1-2-2V5q0-2 2-2M4 19q0-2 2-2h13M9 3v6l2-1 2 1V3",
  filter: "M3 6h18M6 12h12M10 18h4",
  sync: "M4 11a8 8 0 0 1 14-5l2 3m0-5v5h-5M20 13A8 8 0 0 1 6 18l-2-3m0 5v-5h5",
});
const repos = ["core", "cli", "docs"];
const trends = [
  [82, 80, 81, 76, 78, 74, 72],
  [80, 81, 79, 82, 85, 84, 86],
  [88, 90, 86, 89, 89, 92, 91],
];
const records = [
  [
    482,
    0,
    "pull",
    "Retry failed connections with backoff",
    "Open for 21 days and out of draft",
    "Now",
    "mina",
    "network",
  ],
  [
    469,
    0,
    "issue",
    "Timeout when importing large files",
    "No activity for 64 days",
    "Watch",
    "devon",
    "bug",
  ],
  [
    217,
    1,
    "pull",
    "Support custom output paths",
    "Open for 10 days and out of draft",
    "Soon",
    "lin",
    "feature",
  ],
  [
    136,
    2,
    "issue",
    "Broken links in the migration guide",
    "16 days without an owner",
    "Soon",
    "kai",
    "docs",
  ],
  [
    451,
    0,
    "issue",
    "Cache expires before the configured limit",
    "36 days without an owner",
    "Now",
    "ada",
    "bug",
  ],
  [
    487,
    0,
    "pull",
    "Preserve session across redirects",
    "Open for 8 days and out of draft",
    "Soon",
    "ana",
    "auth",
  ],
  [
    215,
    1,
    "issue",
    "Windows paths lose backslashes",
    "18 days without an owner",
    "Soon",
    "sam",
    "bug",
    "Deferred",
  ],
  [
    129,
    2,
    "issue",
    "Document the legacy configuration format",
    "No activity for 70 days",
    "Watch",
    "jay",
    "docs",
    "Dismissed",
  ],
  [491, 0, "issue", "Unexpected format for timestamps", "", "", "kai", "bug"],
  [492, 0, "pull", "Simplify token refresh tests", "", "", "sam", "tests"],
  [493, 0, "issue", "Update the quick start example", "", "", "mina", "docs"],
  [218, 1, "issue", "Print profile names in help", "", "", "jay", "docs"],
  [137, 2, "pull", "Add an upgrade checklist", "", "", "lin", "docs"],
  [411, 0, "issue", "Remove deprecated flags", "", "", "devon", "cleanup"],
].map(([id, r, k, name, why, priority, author, label, state]) => ({
  id,
  r,
  k,
  name,
  why,
  priority,
  author,
  label,
  state: state || (priority ? "Active" : ""),
  closed: id === 411,
  draft: id === 492,
}));
const item = (id) => records.find((x) => x.id === +id);
records.forEach((x) => {
  x.assignee = [469, 491].includes(x.id) ? "sam" : "Unassigned";
  x.base = x.id === 217 ? "next" : "main";
});
const ordered = [451, 482, 215, 136, 217, 487, 129, 469].map(item);
const primary = ["Today", "Projects", "Contributions", "Autopilot", "Activity"];
const projectTabs = [
  "Overview",
  "Issues",
  "Pull requests",
  "Contributors",
  "Policies",
];
const views = [
  {
    name: "Core bugs",
    tab: "Issues",
    r: 0,
    filters: { Label: "bug" },
    visibility: "Workspace",
  },
  {
    name: "Non-draft pull requests",
    tab: "Pull requests",
    r: 0,
    filters: { Draft: "Exclude drafts" },
    visibility: "Personal",
  },
];
const events = [
  [
    "Sam added the documentation label",
    "Succeeded",
    "core · #458",
    "10:18",
    "The worker confirmed the label change.",
    true,
  ],
  [
    "Mina tried to assign #201",
    "Failed",
    "cli · #201",
    "09:41",
    "The assignee was unavailable. No change was applied.",
  ],
  [
    "Ana closed #411",
    "Succeeded",
    "core · #411",
    "08:50",
    "Issue closed on GitHub.",
  ],
];
const notices = [
  { title: "Label added to #458", category: "Action completion" },
  { title: "Review requested on #482", category: "GitHub activity" },
  {
    title: "Core has an unassigned issue",
    category: "Maintenance attention",
    read: true,
  },
];
const prefs = ["Action completion", "GitHub activity", "Maintenance attention"];
const reviewed = new Set();
const paused = new Set(),
  selected = new Set(),
  queued = new Set();
const escapeHtml = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll('"', "&quot;");
const join = (a) => a.join("");
const panel = (s) => "<section>" + s + "</section>";
const line = (a, b = "") =>
  '<div class="line"><div>' + a + "</div>" + b + "</div>";
const text = (a, b) => "<b>" + a + "</b><small>" + b + "</small>";
const title = (a, b = "", action = "") =>
  line("<h1>" + a + "</h1>" + (b ? "<p>" + b + "</p>" : ""), action);
const group = (...a) => '<div class="group">' + join(a) + "</div>";
const plain = (id, label) => btn(id, label, "plain");
const black = (id, label) => btn(id, label, "black");
const glyph = (id, key, label) =>
  `<button class="plain glyph" data-id="${id}" aria-label="${label}" title="${label}">${icon(key)}</button>`;
const details = (label, body, open = false) =>
  `<details ${open ? "open" : ""}><summary>${label}</summary><div>${body}</div></details>`;
const empty = (a, b, action = "") =>
  '<div class="empty">' +
  icon("done") +
  "<h2>" +
  a +
  "</h2><p>" +
  b +
  "</p>" +
  action +
  "</div>";
const repo = (r) => "orbit/" + repos[r];
const context = (x) =>
  repo(x.r) +
  " · " +
  (x.k === "issue" ? "Issue" : "Pull request") +
  " #" +
  x.id;
const gh = (label = "Open in GitHub") => black("github", label + icon("out"));
const tabs = (names, current, prefix = "tab") =>
  '<div class="tabs">' +
  join(
    names.map((n) => btn(prefix + ":" + n, n, n === current ? "chosen" : "")),
  ) +
  "</div>";
const field = (label, values, value) =>
  `<label>${label}<select name="${label}">${join(values.map((v) => "<option " + (v === value ? "selected" : "") + ">" + escapeHtml(v) + "</option>"))}</select></label>`;
const input = (label, value = "") =>
  `<label>${label}<input name="${label}" value="${escapeHtml(value)}" maxlength="50"></label>`;
const dialog = document.querySelector("dialog");
let page = "Today",
  tab = "Active",
  r = 0,
  filters = {},
  expanded,
  session = [],
  pos = 0,
  finished = false,
  feedback = {},
  read = "All",
  timer;
function message(s) {
  const el = document.querySelector("[role=status]");
  el.textContent = s;
  clearTimeout(timer);
  timer = setTimeout(() => (el.textContent = ""), 4000);
}
function modal(name, body) {
  dialog.innerHTML =
    line(
      '<h2 id="title" tabindex="-1">' + name + "</h2>",
      glyph("close", "close", "Close"),
    ) + body;
  if (!dialog.open) dialog.showModal();
  dialog.querySelector("h2").focus();
}
function nav() {
  return (
    '<nav aria-label="Workspace">' +
    join(
      primary.map((n) =>
        btn(
          "go:" + n,
          icon(n) + n,
          (page === "Repository" ? "Projects" : page) === n ? "current" : "",
        ),
      ),
    ) +
    '<div class="bottom">' +
    btn(
      "go:Settings",
      icon("Settings") + "Settings",
      page === "Settings" ? "current" : "",
    ) +
    btn("account", '<span class="avatar">AM</span>Alex Morgan' + icon("down")) +
    "</div></nav>"
  );
}
function spark(i, large = false) {
  const nums = trends[i];
  const points = nums.map((n, j) => j * 50 + "," + (96 - n) * 4).join(" ");
  return `<svg class="${large ? "chart" : "spark"}" role="img" aria-label="Health trend ${nums.join(", ")}" viewBox="-3 0 306 112" preserveAspectRatio="none"><path class="grid" d="M0 30h300M0 70h300M0 110h300"/><polyline points="${points}"/>${large ? nums.map((n, j) => `<circle cx="${j * 50}" cy="${(96 - n) * 4}" r="2"/>`).join("") : ""}</svg>`;
}
function health(i) {
  return btn(
    "repo:" + i,
    icon("repo") +
      "<b>" +
      repos[i] +
      (paused.has(i) ? " (paused)" : "") +
      "</b>" +
      spark(i) +
      "<b>" +
      trends[i].at(-1) +
      "</b>",
    "health plain",
  );
}
function todayList() {
  return ordered.filter(
    (x) =>
      x.state === tab &&
      (!filters.Project || repo(x.r) === filters.Project) &&
      (!filters.Type ||
        filters.Type === (x.k === "issue" ? "Issues" : "Pull requests")) &&
      (!filters.Priority || filters.Priority === x.priority),
  );
}
const describeFilters = () =>
  filterCount()
    ? '<p class="scope">' +
      Object.entries(filters)
        .map(([k, v]) => k + " · " + escapeHtml(v))
        .join(" / ") +
      "</p>"
    : "";
const filterCount = () => Object.keys(filters).length;
function tools(save = false) {
  return (
    group(
      btn(
        "filters",
        icon("filter") +
          "Filters" +
          (filterCount() ? " (" + filterCount() + ")" : ""),
      ),
      btn("views", icon("saved") + "Saved views"),
      save ? plain("save", "Save view") : "",
      filterCount() ? plain("reset", "Clear") : "",
    ) + describeFilters()
  );
}
function decisions(x) {
  return x.state === "Active"
    ? group(
        btn("defer:" + x.id, icon("clock") + "Defer"),
        plain("dismiss:" + x.id, "Dismiss"),
      )
    : x.state
      ? btn("restore:" + x.id, "Restore to Today")
      : "";
}
function evidence(x) {
  const reason = {
    Now: x.k === "pull" ? "14-day review" : "30-day ownership",
    Soon: x.k === "pull" ? "7-day review" : "14-day ownership",
    Watch: "60-day inactivity",
  };
  return (
    "<p>" +
    (x.why
      ? x.why + ". This crossed the " + reason[x.priority] + " threshold. "
      : "") +
    "Opened by @" +
    x.author +
    " · " +
    x.label +
    (x.draft ? " · Draft" : "") +
    "</p>" +
    (x.id === 451 || x.id === 482
      ? plain("go:Contributions", "See contribution findings" + icon("arrow"))
      : "")
  );
}
function row(x, triage = false) {
  const open = expanded === x.id;
  return (
    "<article>" +
    group(
      triage && x.k === "issue" && r !== -1
        ? `<input type="checkbox" aria-label="Select issue ${x.id}" data-check="${x.id}" ${selected.has(x.id) ? "checked" : ""}>`
        : "",
      btn(
        "expand:" + x.id,
        icon(x.k) +
          "<span>" +
          text(
            x.name,
            triage
              ? (r < 0 ? repo(x.r) + " · " : "") +
                  "#" +
                  x.id +
                  " · @" +
                  x.author +
                  " · " +
                  x.label +
                  (x.k === "pull"
                    ? " → " + x.base
                    : x.assignee === "Unassigned"
                      ? ""
                      : " · Assigned to " + x.assignee) +
                  (x.draft ? " · Draft" : "")
              : (x.state === "Deferred"
                  ? escapeHtml(x.until || "Tomorrow") + " · "
                  : "") +
                  repo(x.r) +
                  " · " +
                  x.why,
          ) +
          "</span>",
        "row plain",
      ),
      glyph("actions:" + x.id, "more", "Actions for #" + x.id),
    ) +
    (open
      ? '<div class="expanded">' +
        context(x) +
        (x.note && x.state === "Dismissed"
          ? "<p>" + escapeHtml(x.note) + "</p>"
          : "") +
        evidence(x) +
        group(
          gh(),
          triage ? btn("actions:" + x.id, "Maintenance actions") : decisions(x),
        ) +
        "</div>"
      : "") +
    "</article>"
  );
}
function today() {
  const list = todayList(),
    active = ordered.filter((x) => x.state === "Active");
  const now = active.filter((x) => x.priority === "Now").length;
  const n = active.length,
    projects = new Set(active.map((x) => x.r)).size;
  return (
    title(
      "Today",
      n
        ? n +
            " active " +
            (n === 1 ? "item" : "items") +
            " in " +
            projects +
            (projects === 1 ? " project. " : " projects. ") +
            now +
            (now === 1 ? " needs" : " need") +
            " attention now."
        : "No active items in this sample workspace.",
      list.length && tab === "Active"
        ? black(
            "start",
            "Start review" +
              (filterCount() ? " (" + list.length + ")" : "") +
              icon("arrow"),
          )
        : "",
    ) +
    '<div class="columns"><div>' +
    line(
      "<h2>Maintenance queue</h2>",
      plain("triage", "Triage" + icon("next")),
    ) +
    tabs(["Active", "Deferred", "Dismissed"], tab) +
    tools() +
    panel(
      list.length
        ? join(list.map((x) => row(x)))
        : filterCount()
          ? empty(
              "No matches",
              "Try a different project or priority.",
              btn("reset", "Clear filters"),
            )
          : empty(
              tab === "Active" ? "You’re caught up" : "Nothing here",
              tab === "Active"
                ? "No active items across your projects."
                : "No " + tab.toLowerCase() + " items.",
            ),
    ) +
    "</div><aside>" +
    line(
      "<h2>Project health</h2>",
      glyph("go:Projects", "next", "All projects"),
    ) +
    "<small>7 days · Index out of 100</small>" +
    join(repos.map((_, i) => health(i))) +
    (item(451).state === "Active"
      ? "<hr><h2>Recommendation</h2><small>Shadow mode · core</small><p>Add “needs context” to #451. The report lacks steps to reproduce the cache expiry.</p>" +
        plain("go:Autopilot", "Inspect simulation" + icon("arrow"))
      : "") +
    "<hr>" +
    details(
      "Personal summary",
      line("Seen in focused review", reviewed.size) +
        line(
          "Actions succeeded",
          events.filter((e) => e[1] === "Succeeded").length,
        ) +
        line("Actions failed", events.filter((e) => e[1] === "Failed").length) +
        "<p>" +
        ordered.filter((x) => x.state === "Deferred").length +
        " deferred · " +
        ordered.filter((x) => x.state === "Dismissed").length +
        " dismissed in this sample workspace.</p><p>" +
        events.filter((e) => e[1] === "Queued").length +
        " actions pending.</p>",
    ) +
    "</aside></div>"
  );
}
function review() {
  const x = session[pos];
  if (x) reviewed.add(x.id);
  if (!x)
    return empty(
      "End of review",
      "Skipped items remain active. Opening GitHub makes no change to Today.",
      btn("exit", "Return to Today"),
    );
  return (
    '<div class="focus">' +
    line(
      plain("exit", icon("back") + "Today"),
      "Item " + (pos + 1) + " of " + session.length,
    ) +
    `<progress value="${pos + 1}" max="${session.length}"></progress>` +
    panel(
      "<small>" +
        context(x) +
        "</small><h1>" +
        x.name +
        "</h1><p>" +
        x.why +
        ".</p>" +
        details("Why this surfaced", evidence(x)) +
        group(gh(), decisions(x), plain("skip", "Skip" + icon("arrow"))) +
        "<small>Defer and dismiss only change your list. Skip keeps this item active.</small>",
    ) +
    "</div>"
  );
}
function projectEvidence() {
  const issues = records.filter(
    (x) => x.k === "issue" && !x.closed && x.r === r,
  );
  return (
    details(
      "Issue flow and backlog",
      line("Opened in 30 days", [2, 2, 1][r]) +
        line("Closed in 30 days", [1, 3, 4][r]) +
        line(
          "Open without an owner",
          issues.filter((x) => x.assignee === "Unassigned").length,
        ) +
        line(
          "Quiet for at least 60 days",
          issues.filter((x) => x.priority === "Watch").length,
        ) +
        btn("tab:Issues", "Triage issues" + icon("arrow")),
    ) +
    details(
      "Synchronization",
      line("Last incremental sync", "12 minutes ago") +
        line("Status", paused.has(r) ? "Paused" : "Active") +
        btn("go:Settings", "Manage synchronization"),
    )
  );
}
const score = (i) => trends[i].at(-1);
const openCount = (i, k) =>
  records.filter((x) => x.r === i && x.k === k && !x.closed).length;
function projects() {
  return (
    title(
      "Projects",
      "Three connected repositories",
      btn("triage", "Cross-project triage"),
    ) +
    panel(
      join(
        repos.map((name, i) =>
          btn(
            "repo:" + i,
            icon("repo") +
              "<span>" +
              text(
                repo(i),
                openCount(i, "issue") +
                  " issues · " +
                  openCount(i, "pull") +
                  " pull requests",
              ) +
              "</span>" +
              spark(i) +
              "<span>" +
              text(
                score(i) + " / 100",
                paused.has(i) ? "Paused" : i ? "Healthy" : "Steady",
              ) +
              "</span>" +
              icon("next"),
            "directory plain",
          ),
        ),
      ),
    ) +
    line(
      "<p>Health over the last 7 days</p>",
      plain("go:Settings", "Manage sync" + icon("arrow")),
    )
  );
}
function overview() {
  return (
    '<div class="columns"><div>' +
    panel(
      line("<h2>Maintenance health</h2>", btn("health", "How it works")) +
        "<h1>" +
        score(r) +
        " / 100</h1><p>" +
        (r ? "Healthy" : "Steady") +
        " · " +
        (score(r) - trends[r][0]) +
        " points over the last week</p><small>" +
        [
          "Review is the lowest component at 50 / 100.",
          "Review is the lowest component at 80 / 100.",
          "Backlog is the lowest component at 87 / 100.",
        ][r] +
        "</small>" +
        spark(r, true) +
        line("Dec 13", "Dec 19") +
        details(
          "Daily values",
          join(trends[r].map((n, i) => line("December " + (13 + i), n))),
        ),
    ) +
    "<h2>Maintenance findings</h2>" +
    panel(join(ordered.filter((x) => x.r === r).map((x) => row(x)))) +
    projectEvidence() +
    "</div><aside><h2>Open work</h2>" +
    btn(
      "tab:Issues",
      "Issues <b>" + openCount(r, "issue") + "</b>",
      "health plain",
    ) +
    btn(
      "tab:Pull requests",
      "Pull requests <b>" + openCount(r, "pull") + "</b>",
      "health plain",
    ) +
    "<hr><h2>Review backlog</h2><p>" +
    [
      "Two non-draft requests have been open for over a week. One has reached three weeks.",
      "One pull request has been open for 10 days.",
      "No open pull requests have crossed the review threshold.",
    ][r] +
    "</p>" +
    plain("tab:Pull requests", "Inspect requests" + icon("arrow")) +
    "<hr><h2>Contributor experience</h2><p>" +
    [
      "Mina is waiting for a response on her first change to core.",
      "Lin is waiting for review on #217.",
      "Kai’s migration guide issue still needs an owner.",
    ][r] +
    "</p>" +
    plain("tab:Contributors", "See participation" + icon("arrow")) +
    "</aside></div>"
  );
}
function triageList() {
  return records
    .filter(
      (x) =>
        (!filters.Assignee || x.assignee === filters.Assignee) &&
        (!filters.Base || x.base === filters.Base) &&
        (r < 0 || x.r === r) &&
        x.k === (tab === "Issues" ? "issue" : "pull") &&
        x.closed === (filters.State === "Closed") &&
        (!filters.Label || x.label === filters.Label) &&
        (!filters.Author || x.author === filters.Author) &&
        (!filters.Draft || x.draft === (filters.Draft === "Draft only")) &&
        (!filters.Search ||
          x.name.toLowerCase().includes(filters.Search.toLowerCase())) &&
        (!filters.Project || repo(x.r) === filters.Project),
    )
    .sort((a, b) =>
      filters.Sort === "Oldest first"
        ? a.id - b.id
        : filters.Sort === "Newest first"
          ? b.id - a.id
          : 0,
    );
}
function triage() {
  const list = triageList();
  return (
    tools(true) +
    (selected.size
      ? line(
          "<b>" + selected.size + " selected</b>",
          group(
            plain("clear", "Clear selection"),
            black("bulk", "Bulk actions"),
          ),
        )
      : "<p>" +
        (filters.State || "Open") +
        " · " +
        list.length +
        " results" +
        (r < 0 ? " · Open a project for bulk issue actions." : "") +
        "</p>") +
    panel(
      list.length
        ? join(list.map((x) => row(x, true)))
        : empty(
            "No matching " + tab.toLowerCase(),
            "No results in this project scope.",
            btn("reset", "Clear filters"),
          ),
    )
  );
}
function repository() {
  return (
    plain("go:Projects", icon("back") + "Projects") +
    title(
      r < 0 ? "Cross-project triage" : repo(r),
      r < 0
        ? "All repositories"
        : paused.has(r)
          ? "Paused · Last known figures may be stale."
          : "Last synced 12 minutes ago · main",
      r < 0 ? "" : btn("github", "GitHub" + icon("out")),
    ) +
    tabs(r < 0 ? projectTabs.slice(1, 3) : projectTabs, tab) +
    (tab === "Overview"
      ? overview()
      : tab === "Policies"
        ? "<p>Shadow mode only. No automatic changes.</p>" + policy()
        : tab === "Contributors"
          ? "<h2>Participation</h2><p>Observed repository activity, grouped by contributor.</p>" +
            panel(
              join(
                [
                  ...new Set(
                    records.filter((x) => x.r === r).map((x) => x.author),
                  ),
                ].map((a, i) =>
                  details(
                    "@" + a,
                    join(
                      [
                        "Issues opened",
                        "Pull requests opened",
                        "Reviews submitted",
                        "Comments",
                        "Commits",
                      ].map((s, j) => line(s, [3, 2, 6, 8, 4][j] + i)),
                    ),
                  ),
                ),
              ),
            )
          : triage())
  );
}
const findings = [
  [
    451,
    "Missing context",
    "The report describes early cache expiry during a large import but gives no reproduction steps.",
    "Ask which request triggers the timeout and how to reproduce it.",
    "The bug description contains no sequence of steps. This is a rule match, not a judgment about the author.",
  ],
  [
    482,
    "Awaiting review",
    "Mina’s first change to core is waiting for a maintainer.",
    "Review the change or acknowledge the wait.",
    "No review in the synchronized history. No prior contribution by Mina to this repository was found in the available data.",
  ],
  [
    217,
    "Missing context",
    "The description does not explain how output paths were tested.",
    "Ask which platforms were tested.",
    "No testing information found in the pull request description.",
  ],
  [
    487,
    "Unanswered feedback",
    "Ana responded after the last review.",
    "Check whether the follow-up answers the reviewer’s question.",
    "A contributor comment followed a review. No later maintainer response was recorded. This waiting state is inferred.",
  ],
];
function contributions() {
  return (
    title("Contributions", "Where a response or more context could help.") +
    tabs(
      ["All", "Missing context", "Awaiting review", "Unanswered feedback"],
      tab,
    ) +
    join(
      findings
        .filter((f) => tab === "All" || tab === f[1])
        .map(([id, type, why, step, e]) => {
          const x = item(id);
          return (
            '<div class="finding">' +
            group(
              icon(x.k),
              "<small>" + type + " · " + context(x) + "</small>",
            ) +
            "<h2>" +
            x.name +
            "</h2><p>" +
            (feedback[id]
              ? "Your feedback · " + feedback[id]
              : why + " " + step) +
            "</p>" +
            details(
              "Evidence and feedback",
              "<p>" +
                e +
                "</p>" +
                group(
                  gh(),
                  feedback[id] && type === "Missing context"
                    ? "<b>" + feedback[id] + "</b>"
                    : type === "Missing context"
                      ? group(
                          btn("feedback:" + id, "Not applicable"),
                          plain("hide:" + id, "Dismiss finding"),
                        )
                      : btn("correct:" + id, "Correct waiting state"),
                  btn("related:" + id, "Related work"),
                ),
            ) +
            "</div>"
          );
        }),
    ) +
    "<small>Examples from synchronized conversations. Findings can change with new evidence.</small>"
  );
}
function policy() {
  if (r !== 0)
    return empty(
      "No policy configured",
      "Add .backtrack.yml in " + repo(r) + " to simulate rules.",
      btn("github", "Open repository" + icon("out")),
    );
  return (
    panel(
      line(
        text("core / .backtrack.yml", "Revision 6 · Valid · Synced today"),
        btn("syncPolicy", icon("sync") + "Refresh"),
      ) +
        details(
          "Inspect policy",
          "<p>When an issue lacks reproduction steps, suggest adding the “needs context” label. Effective permission is limited to suggestions.</p><p>Contents read access granted. Edit the file in the default branch to change this rule.</p>" +
            btn("github", "Open .backtrack.yml" + icon("out")),
        ),
    ) +
    line("<h2>Shadow evaluations</h2>", btn("simulate", "Run simulation")) +
    '<div class="finding"><small>Today · 10:12 · Issue #451</small><h2>Add the “needs context” label</h2><p>The cache report lacks reproduction steps. Backtrack would suggest a label so the team can request clarification.</p>' +
    details(
      "Evidence and safety checks",
      "<p>Revision 6 matched a missing reproduction steps finding on orbit/core #451. The issue is open. The installation has issue write access. Shadow mode prevents execution.</p>" +
        btn("go:Contributions", "Inspect findings" + icon("arrow")),
    ) +
    "</div><h2>Earlier results</h2>" +
    details(
      "Yesterday · #469 · No match",
      "<p>Revision 6 found reproduction steps. No label suggested or applied.</p>",
    ) +
    details(
      "December 17 · #451 · Blocked",
      "<p>Revision 5 matched, but issue write permission was unavailable. No change was made.</p>",
    )
  );
}
function autopilot() {
  return (
    title(
      "Autopilot",
      "Shadow mode only. Simulations make no changes on GitHub.",
    ) +
    tabs(repos, repos[r], "policy") +
    policy()
  );
}
function activity() {
  let list = events.filter(
    (e) =>
      (!filters.Outcome || e[1] === filters.Outcome) &&
      (!filters.Project ||
        filters.Project === repo(repos.indexOf(e[2].split(" ")[0]))) &&
      (!filters.Actor || e[0].startsWith(filters.Actor + " ")),
  );
  const shown = notices.filter(
    (n) =>
      !n.hidden &&
      (read === "All" ||
        n.read === (read === "Read") ||
        (!n.read && read === "Unread")),
  );
  return (
    title("Activity", "Today · December 19") +
    tabs(["Actions", "GitHub", "Notifications"], tab) +
    (tab === "Actions"
      ? line(
          "<h2>Maintenance actions</h2>",
          group(
            btn("filters", icon("filter") + (filters.Outcome || "Filters")),
            filterCount() ? plain("reset", "Clear") : "",
          ),
        ) +
        describeFilters() +
        (list.length
          ? join(
              list.map((e) =>
                details(
                  e[3] + " · " + e[0] + " · " + e[1],
                  "<p>" +
                    e[2] +
                    " · " +
                    e[4] +
                    "</p>" +
                    group(
                      btn("github", "View on GitHub" + icon("out")),
                      e[5] ? btn("undo:" + events.indexOf(e), "Undo") : "",
                    ),
                ),
              ),
            )
          : empty(
              "No matching actions",
              "Choose another outcome.",
              btn("reset", "Clear filters"),
            ))
      : tab === "GitHub"
        ? "<h2>Repository events</h2>" +
          join(
            [
              "10:04 · Ana commented on core #487",
              "09:32 · Lin opened docs #137",
              "08:50 · Ana closed core #411",
            ].map((t) =>
              details(t, btn("github", "View on GitHub" + icon("out"))),
            ),
          )
        : tabs(["All", "Unread", "Read"], read, "read") +
          line("<h2>Notifications</h2>", btn("readAll", "Mark all read")) +
          (shown.length
            ? join(
                shown.map((n) =>
                  line(
                    text(
                      n.title,
                      n.category + " · " + (n.read ? "Read" : "Unread"),
                    ),
                    group(
                      n.read
                        ? ""
                        : btn("seen:" + notices.indexOf(n), "Mark read"),
                      plain("archive:" + notices.indexOf(n), "Dismiss"),
                    ),
                  ),
                ),
              )
            : empty("No notifications", "You’re up to date.")))
  );
}
function settings() {
  return (
    title("Settings", "Orbit workspace · Administrator") +
    "<h2>GitHub connection</h2>" +
    panel(
      line(
        text("Orbit", "GitHub App installed · 3 repositories"),
        btn("reconcile", "Check access"),
      ) +
        details(
          "Manage installations",
          group(
            btn("github", "Connect installation"),
            btn("disconnect", "Disconnect"),
          ),
        ),
    ) +
    "<h2>Repository synchronization</h2>" +
    panel(
      join(
        repos.map((n, i) =>
          line(
            text(
              repo(i),
              paused.has(i)
                ? "Paused"
                : queued.has(i)
                  ? "Incremental sync queued"
                  : "Synced 12 minutes ago",
            ),
            group(
              plain("pause:" + i, paused.has(i) ? "Activate" : "Pause"),
              paused.has(i) ? "" : btn("sync:" + i, icon("sync") + "Sync"),
            ),
          ),
        ),
      ),
    ) +
    "<h2>In-app notifications</h2>" +
    join(
      prefs.map(
        (n, i) =>
          '<label class="toggle"><input type="checkbox" data-pref="' +
          i +
          '" ' +
          (prefsOff.has(i) ? "" : "checked") +
          ">" +
          n +
          "</label>",
      ),
    ) +
    "<hr>" +
    btn("views", "Manage saved views")
  );
}
const prefsOff = new Set();
function render(focus = "main") {
  const screens = {
    Today: today,
    Projects: projects,
    Repository: repository,
    Activity: activity,
    Settings: settings,
    Autopilot: autopilot,
    Contributions: contributions,
  };
  const reviewing = session.length || finished;
  const unread = notices.filter((n) => !n.read && !n.hidden).length;
  document.title = page + " · Orbit · Backtrack";
  app.innerHTML =
    "<header>" +
    brand +
    nav() +
    '</header><div class="bar">' +
    group(
      glyph("menu", "menu", "Navigation"),
      "<b>Orbit</b><small>Sample workspace</small>",
    ) +
    group(
      '<a href="screens/index.html">Gallery</a>',
      glyph("alerts", "bell", "Notifications, " + unread + " unread") +
        (unread ? '<span class="dot"></span>' : ""),
    ) +
    '</div><main id="content" tabindex="-1">' +
    (reviewing ? review() : screens[page]()) +
    "</main>";
  app
    .querySelectorAll(".current,.chosen")
    .forEach((b) => b.setAttribute("aria-current", "page"));
  app
    .querySelectorAll(".row")
    .forEach((b) =>
      b.setAttribute("aria-expanded", b.dataset.id === "expand:" + expanded),
    );
  if (session.length || finished) window.scrollTo(0, 0);
  const target = [...app.querySelectorAll("[data-id]")].find(
    (b) => b.dataset.id === focus,
  );
  if (focus !== false)
    (target || app.querySelector("main")).focus({ preventScroll: !!target });
}
function reset() {
  selected.clear();
  filters = {};
  expanded = null;
  session = [];
  finished = false;
  pos = 0;
}
function go(name, t, project = 0) {
  reset();
  page = name;
  r = project;
  tab =
    t ||
    {
      Today: "Active",
      Repository: "Overview",
      Contributions: "All",
      Activity: "Actions",
    }[page] ||
    "";
  window.scrollTo(0, 0);
}
function filterDialog() {
  const pick = (label, options) =>
    field(label, ["Any", ...options], filters[label]);
  const project = pick(
    "Project",
    repos.map((_, i) => repo(i)),
  );
  modal(
    "Filters",
    (page === "Today"
      ? project +
        pick("Type", ["Issues", "Pull requests"]) +
        pick("Priority", ["Now", "Soon", "Watch"])
      : page === "Activity"
        ? project +
          pick("Actor", ["Alex", "Sam", "Ana", "Mina"]) +
          pick("Outcome", ["Succeeded", "Failed", "Queued"])
        : (r < 0 ? project : "") +
          field("State", ["Open", "Closed"], filters.State) +
          pick("Sort", ["Oldest first", "Newest first"]) +
          (tab === "Issues"
            ? input("Search", filters.Search) +
              pick("Label", [...new Set(records.map((x) => x.label))]) +
              pick("Assignee", ["sam"])
            : pick("Author", [...new Set(records.map((x) => x.author))]) +
              pick("Draft", ["Draft only", "Exclude drafts"]) +
              pick("Base", ["main", "next"]))) +
      group(black("apply", "Apply filters"), plain("reset", "Reset")),
  );
}
function saved() {
  modal(
    "Saved views",
    "<p>Open a saved issue or pull request queue.</p>" +
      join(
        views.map((v, i) =>
          line(
            btn(
              "view:" + i,
              text(
                escapeHtml(v.name),
                (v.r < 0 ? "All projects" : repo(v.r)) +
                  " · " +
                  v.tab +
                  " · " +
                  v.visibility +
                  (v.isDefault ? " · Default" : "") +
                  (v.description ? " · " + escapeHtml(v.description) : ""),
              ),
              "plain",
            ),
            plain("edit:" + i, "Edit"),
          ),
        ),
      ) +
      (views.length ? "" : "<p>Save a view from project triage.</p>"),
  );
}
function values() {
  return Object.fromEntries(
    [...dialog.querySelectorAll("[name]")]
      .map((n) => [n.name, n.value.trim()])
      .filter(
        ([k, v]) =>
          v &&
          (v !== "Any" ||
            dialog.querySelector('[name="' + k + '"]').tagName === "INPUT"),
      ),
  );
}
function confirmAction(label, description, action = "simulateOnly") {
  modal(
    label,
    "<p>" +
      description +
      "</p><small>Prototype only. No external changes will be made.</small>" +
      group(black(action, "Confirm"), plain("close", "Cancel")),
  );
}
function actions(x) {
  modal(
    "Maintenance actions",
    "<p>" +
      context(x) +
      " · " +
      x.name +
      "</p>" +
      group(gh(), page === "Today" ? decisions(x) : "") +
      details("Manual GitHub actions", operations(x.k, [x.id], x.closed), true),
  );
}
function operations(kind, ids, closed) {
  const options = [
    closed ? "Reopen" : "Close",
    ...(kind === "issue"
      ? ["Add label", "Remove label", "Assign", "Unassign"]
      : []),
  ];
  return (
    field("Action", options) +
    (kind === "issue" ? input("Label or login") : "") +
    btn("preview:" + ids.join(","), "Preview changes")
  );
}
let relation, pending;
function advance() {
  if (++pos >= session.length) {
    session = [];
    finished = true;
  }
}
document.addEventListener("change", (e) => {
  const { check, pref } = e.target.dataset;
  if (check) {
    if (e.target.checked) selected.add(+check);
    else selected.delete(+check);
    render(false);
    document
      .querySelector('[data-check="' + check + '"]')
      .focus({ preventScroll: true });
  }
  if (pref) {
    if (e.target.checked) prefsOff.delete(+pref);
    else prefsOff.add(+pref);
    message("Sample preference updated");
  }
});
document.addEventListener("click", (e) => {
  const button = e.target.closest("button");
  if (!button) return;
  const [id, arg] = button.dataset.id.split(":");
  const i = Number(arg),
    x = item(i);
  let focus = "main",
    note = "";
  switch (id) {
    case "close":
      return dialog.close();
    case "menu":
      return modal("Navigation", nav());
    case "account":
      return modal(
        "Alex Morgan",
        "<p>Orbit · Administrator</p><p>This sample has one workspace. Account switching and sign-out require a live session.</p>" +
          btn("go:Settings", "Workspace settings"),
      );
    case "github":
      return modal(
        "GitHub handoff",
        "<p>This would open the selected resource in a new tab. Your queue stays unchanged.</p>" +
          btn("close", "Return to Backtrack"),
      );
    case "go":
      go(arg);
      break;
    case "alerts":
      go("Activity", "Notifications");
      break;
    case "repo":
      go("Repository", "Overview", i);
      break;
    case "policy":
      r = repos.indexOf(arg);
      focus = button.dataset.id;
      break;
    case "tab":
      reset();
      tab = arg;
      if (page === "Repository")
        filters = {
          ...views.find((v) => v.tab === tab && v.r === r && v.isDefault)
            ?.filters,
        };
      focus = button.dataset.id;
      break;
    case "triage":
      go("Repository", "Issues", -1);
      filters = {
        ...views.find((v) => v.tab === tab && v.r === r && v.isDefault)
          ?.filters,
      };
      break;
    case "expand":
      expanded = expanded === i ? null : i;
      focus = button.dataset.id;
      break;
    case "start":
      session = todayList();
      pos = 0;
      window.scrollTo(0, 0);
      break;
    case "exit":
      session = [];
      finished = false;
      break;
    case "skip":
      advance();
      note = "Skipped. Kept active in Today.";
      break;
    case "defer":
      return modal(
        "Defer for yourself",
        field("Return", ["Tomorrow", "Later today", "One week"]) +
          black("later:" + i, "Defer item"),
      );
    case "dismiss":
      return modal(
        "Dismiss for yourself",
        "<p>Hide this item until the reading changes. The conversation on GitHub stays open.</p>" +
          input("Optional note") +
          black("hideItem:" + i, "Dismiss item"),
      );
    case "restore":
    case "later":
    case "hideItem":
      if (!session.length) {
        const list = todayList(),
          index = list.indexOf(x);
        focus =
          list.length > 1
            ? "expand:" + (list[index + 1] || list[index - 1]).id
            : "tab:" + tab;
      }
      x.state =
        id === "restore" ? "Active" : id === "later" ? "Deferred" : "Dismissed";
      x.until = values().Return;
      x.note = values()["Optional note"];
      if (session.length) advance();
      note = id === "restore" ? "Restored to Today" : x.state + " for you";
      break;
    case "actions":
      return actions(x);
    case "filters":
      return filterDialog();
    case "apply":
      filters = values();
      if (filters.State === "Open") delete filters.State;
      selected.clear();
      expanded = null;
      focus = "filters";
      break;
    case "reset":
      filters = {};
      selected.clear();
      focus = "filters";
      break;
    case "views":
      return saved();
    case "save":
    case "edit":
      return modal(
        id === "save" ? "Save view" : "Edit view",
        input("Name", views[i]?.name) +
          input("Description", views[i]?.description) +
          field(
            "Default view",
            ["No", "Yes"],
            views[i]?.isDefault ? "Yes" : "No",
          ) +
          field("Visibility", ["Personal", "Workspace"], views[i]?.visibility) +
          group(
            black("store:" + (arg ?? -1), "Save"),
            arg ? plain("delete:" + i, "Delete") : "",
          ),
      );
    case "delete":
      return confirmAction(
        "Delete view",
        "Remove this saved view?",
        "remove:" + i,
      );
    case "remove":
      views.splice(i, 1);
      return saved();
    case "store": {
      const v = values();
      if (!v.Name) {
        const f = dialog.querySelector("input");
        f.required = true;
        f.value = "";
        f.reportValidity();
        return;
      }
      const data = {
        name: v.Name,
        description: v.Description,
        visibility: v.Visibility,
        isDefault: v["Default view"] === "Yes",
      };
      if (data.isDefault)
        views
          .filter(
            (a) =>
              a.r === (views[i]?.r ?? r) && a.tab === (views[i]?.tab ?? tab),
          )
          .forEach((a) => (a.isDefault = false));
      if (i === -1) views.push({ ...data, tab, r, filters: { ...filters } });
      else Object.assign(views[i], data);
      return saved();
    }
    case "view": {
      const v = views[i];
      go("Repository", v.tab, v.r);
      filters = { ...v.filters };
      break;
    }
    case "clear":
      selected.clear();
      break;
    case "bulk":
      return modal(
        "Bulk issue actions",
        "<p>" +
          selected.size +
          " selected in " +
          repo(r) +
          "</p>" +
          operations("issue", [...selected], filters.State === "Closed"),
      );
    case "preview": {
      const v = values(),
        action = v.Action,
        value = v["Label or login"];
      if (!["Close", "Reopen"].includes(action) && !value) {
        const f = dialog.querySelector("input");
        f.required = true;
        f.value = "";
        f.reportValidity();
        return;
      }
      const targets = arg.split(",").map(item);
      const eligible = (x) =>
        !paused.has(x.r) &&
        (action !== "Remove label" || value === x.label) &&
        (action !== "Add label" || value !== x.label);
      pending = {
        targets: targets.filter(eligible),
        name:
          action +
          (["Close", "Reopen"].includes(action) ? "" : " " + escapeHtml(value)),
      };
      return modal(
        "Preview changes",
        "<p>" +
          pending.name +
          " · " +
          repo(targets[0].r) +
          "</p>" +
          join(
            targets.map((x) =>
              line(
                "#" + x.id + " " + x.name,
                eligible(x) ? "Eligible" : "Skipped",
              ),
            ),
          ) +
          "<p>Sample eligibility only. Confirming adds pending entries to Activity.</p>" +
          group(
            pending.targets.length ? black("queue", "Confirm action") : "",
            plain("close", "Cancel"),
          ),
      );
    }
    case "queue":
      pending.targets.forEach((x) =>
        events.unshift([
          "Alex · " + pending.name,
          "Queued",
          repos[x.r] + " · #" + x.id,
          "Now",
          "Awaiting worker confirmation.",
        ]),
      );
      selected.clear();
      pending = null;
      note = "Sample actions queued in Activity";
      break;
    case "undo":
      return confirmAction(
        "Undo label change",
        "Remove the documentation label from core #458?",
        "reverse:" + i,
      );
    case "reverse":
      events[i][5] = false;
      events.unshift([
        "Alex requested label removal",
        "Queued",
        "core · #458",
        "Now",
        "Reverses Sam’s label change if successful.",
      ]);
      break;
    case "read":
      read = arg;
      focus = button.dataset.id;
      break;
    case "readAll":
      focus = "readAll";
      notices.forEach((n) => (n.read = true));
      break;
    case "seen":
      notices[i].read = true;
      break;
    case "archive":
      notices[i].hidden = true;
      break;
    case "health":
      return modal(
        "Health index",
        "<p>Weighted maintenance signals over a 30-day window. The chart shows seven daily snapshots.</p>" +
          join(
            [
              "Triage · 35%",
              "Response · 30%",
              "Review · 20%",
              "Backlog · 15%",
            ].map((t, j) =>
              line(
                t,
                [
                  [75, 80, 50, 78],
                  [85, 90, 80, 88],
                  [90, 95, 90, 87],
                ][r][j] + " / 100",
              ),
            ),
          ) +
          "<p>Complete sample coverage. Missing components are excluded and weights adjusted. This index does not measure code quality.</p>",
      );
    case "related":
      return modal(
        "Related work",
        i === 451
          ? "<p>Possible relationship with core #469. Both reports describe timeouts during large imports. This is an inference.</p>" +
              (relation
                ? "<p>Recorded decision · " + relation + "</p>"
                : group(
                    btn("relation", "Confirm relationship"),
                    btn("relation", "Reject relationship"),
                  ))
          : "<p>No related items in this sample.</p>",
      );
    case "relation":
      relation = button.textContent;
      return modal(
        "Feedback",
        "<p>Sample response recorded. GitHub stays unchanged.</p>",
      );
    case "feedback":
    case "hide":
      feedback[i] = id === "hide" ? "Dismissed" : "Not applicable";
      note = "Finding marked " + feedback[i].toLowerCase();
      break;
    case "correct":
      return modal(
        "Correct waiting state",
        field("State", [
          "Waiting for maintainer",
          "Waiting for contributor",
          "Waiting for review",
          "Awaiting information",
          "Blocked",
          "Exempt",
          "Unknown",
          "Computed",
        ]) + black("corrected:" + i, "Save correction"),
      );
    case "corrected":
      feedback[i] = values().State;
      if (feedback[i] === "Computed") delete feedback[i];
      note = "Waiting state updated";
      break;
    case "syncPolicy":
    case "simulate":
      return modal(
        "Shadow mode",
        id === "simulate"
          ? "<p>Sample run · #451 matched and #469 did not. No GitHub writes.</p>"
          : "<p>Revision 6 is the latest sample revision. No network request was sent.</p>",
      );
    case "reconcile":
      return modal(
        "Installation report",
        "<p>Three repositories available. No differences to apply.</p>",
      );
    case "disconnect":
      return confirmAction(
        "Disconnect installation",
        "This would stop synchronization for three repositories.",
      );
    case "simulateOnly":
      note = "Confirmation preview only";
      break;
    case "pause":
      if (paused.has(i)) paused.delete(i);
      else paused.add(i);
      focus = button.dataset.id;
      break;
    case "sync":
      queued.add(i);
      focus = button.dataset.id;
      note = "Sample sync queued";
      break;
    default:
      return;
  }
  dialog.close();
  render(focus);
  if (note) message(note);
});
render(false);
