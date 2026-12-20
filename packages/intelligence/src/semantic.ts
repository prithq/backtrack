import { dimensions, fingerprint, type Provider } from "./core.js";

export const corpusVersion = "maintenance/v1";
function report(number: number, title: string, body: string, label = "bug", state = "open", kind = "issue") {
  return { number, title, body, label, state, kind, revision: state === "reopened" ? 2 : 1,
    created: new Date(Date.UTC(2026, 0, number)).toISOString().slice(0, 10) };
}
export type Report = ReturnType<typeof report>;
export const development = [
  report(1, "CSV export stops at 100 rows", "Downloads end early with E_LIMIT."),
  report(2, "Spreadsheet download is incomplete", "E_LIMIT after the hundredth record.", "bug", "reopened"),
  report(3, "CSV export fails on accents", "E_UTF8 even for a single row."),
  report(4, "Schedule a weekly digest", "Let admins choose a weekday.", "feature"),
  report(5, "Add digest time zones", "Set delivery time per team. See #4.", "feature", "open", "pull"),
  report(6, "CSV export broken", "No steps available."),
  report(7, "CSV export stops at 100 rows again", "E_LIMIT in the download log.", "bug", "closed")
];
export const heldOut = [
  report(11, "Avatar upload fails", "E_SIZE with a 2 MB image."),
  report(12, "Cannot change profile picture", "E_SIZE for two megabytes.", "bug", "reopened"),
  report(13, "Avatar upload fails", "Only E_AUTH, small images fail too."),
  report(14, "Avatar upload fails again", "E_SIZE on 2 MB files.", "bug", "closed"),
  report(15, "Avatar upload fails", "Unknown."),
  report(16, "Allow dark mode", "Add a theme toggle.", "feature"),
  report(17, "Schedule dark mode", "Follow system theme.", "feature"),
  report(18, "Upload profile picture", "Add a crop tool.", "feature"),
  report(19, "Build cache expired", "E_CACHE on CI.")
];
export function canonical({ kind, number, revision, title, body, label, created, state }: Report) {
  return JSON.stringify({ version: corpusVersion, kind, number, revision, title, body, label, created, state });
}

// Offline concept projection. Never uses expected relationship labels.
export function vector(text: string) {
  const values = [/csv|spreadsheet/, /digest/, /avatar|profile picture/, /dark mode|theme/, /cache/,
    /e_limit/, /e_utf8/, /e_size/, /e_auth/, /feature/].map(pattern => Number(pattern.test(text.toLowerCase())));
  return Array.from({ length: dimensions }, (_, i) => values[i] ?? 0);
}
export const offline: Provider = {
  name: "fake", models: { embed: "concept-v1" },
  async invoke({ text }, signal) {
    signal.throwIfAborted();
    return { value: vector(text), usage: { input: Math.ceil(text.length / 4), output: 0 } };
  }
};
export type Scope = { organizationId: string; repositoryId: string };
export function embedding({ organizationId, repositoryId }: Scope, modelRevision: string, item: Report) {
  const text = canonical(item);
  const space = { provider: offline.name, model: offline.models.embed!, modelRevision, dimensions,
    normalization: "none", representation: corpusVersion, documentTask: "default", queryTask: "default" };
  const identity = { organizationId, repositoryId, source: "maintenance/" + item.kind + "/" + item.number,
    revision: item.revision, fingerprint: fingerprint(text), operation: "embed" as const,
    embeddingSpace: JSON.stringify(space) };
  const data = { ...identity, provider: space.provider, model: space.model, dimensions,
    analyzerVersion: corpusVersion, promptVersion: corpusVersion, operatingMode: "fake",
    configurationRevision: 0, dedupeKey: fingerprint(JSON.stringify(identity)) };
  return { data, text, item };
}
export function cosine(a: number[], b: number[]) {
  if (a.length !== dimensions || b.length !== dimensions) return NaN;
  let dot = 0, aa = 0, bb = 0;
  for (let i = 0; i < dimensions; i++) {
    dot += a[i] * b[i];
    aa += a[i] ** 2;
    bb += b[i] ** 2;
  }
  return dot / Math.sqrt(aa * bb);
}
export function candidates(rows: { item: Report; embedding: number[] }[]) {
  const window = rows.slice(0, 32).sort((a, b) => a.item.number - b.item.number);
  return window.flatMap(({ item: left, embedding }, i) => window.slice(i + 1)
    .map(({ item: right, embedding: other }) => ({ left, right, similarity: cosine(embedding, other) }))
    .filter(pair => pair.similarity >= 0.45)
    .sort((a, b) => b.similarity - a.similarity || a.right.number - b.right.number).slice(0, 4))
    .sort((a, b) => b.similarity - a.similarity || a.left.number - b.left.number || a.right.number - b.right.number)
    .slice(0, 12);
}

export function documents(scope: Scope, revision: string) {
  return development.slice(0, 32).map(item => embedding(scope, revision, item));
}
