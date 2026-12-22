import { createHash } from "node:crypto";

/**
 * Small, deterministic text primitives shared by the evidence analyzers.
 * Nothing here calls a model, a network, or a database.
 */

export const DAY_MS = 86_400_000;

export const normalizeWhitespace = (value: string): string =>
  value.replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").trim();

export const stripComments = (value: string): string =>
  value.replace(/<!--[\s\S]*?-->/g, " ");

export const cleanBody = (value: string | null | undefined): string =>
  normalizeWhitespace(stripComments(value ?? ""));

export const bodyWordCount = (value: string | null | undefined): number => {
  const clean = cleanBody(value);
  return clean.length === 0 ? 0 : clean.split(/\s+/).length;
};

export const isPlaceholderBody = (value: string | null | undefined): boolean => {
  const clean = cleanBody(value).toLowerCase();
  if (clean.length < 12) return true;
  return /^(please )?(describe|add|enter|write|provide|todo|tbd|n\/a|none)[\s.!]*$/i.test(
    clean
  );
};

const escapeRegExp = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const hasSection = (body: string, aliases: readonly string[]): boolean => {
  if (!body) return false;
  return aliases.some((alias) => {
    const escaped = escapeRegExp(alias);
    const heading = new RegExp(
      `(^|\\n)\\s{0,3}(#{1,6}\\s*|\\*\\*\\s*)?${escaped}\\s*(\\*\\*)?\\s*:?\\s*(\\n|$)`,
      "i"
    );
    return heading.test(body);
  });
};

export const hasPhrase = (body: string, aliases: readonly string[]): boolean => {
  if (!body) return false;
  const normalized = body.toLowerCase();
  return aliases.some((alias) => {
    const escaped = escapeRegExp(alias.toLowerCase());
    return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i").test(normalized);
  });
};

export const hasNumberedSteps = (body: string): boolean => {
  if (!body) return false;
  const numbered = body.match(/(^|\n)\s*\d+[.)]\s+\S+/g) ?? [];
  if (numbered.length >= 2) return true;
  const bullets = body.match(/(^|\n)\s*[-*]\s+\S+/g) ?? [];
  return bullets.length >= 3 && hasPhrase(body, ["steps", "reproduce", "repro"]);
};

export const codeBlocks = (body: string): string[] => {
  const blocks: string[] = [];
  const fenced = /```[^\n]*\n([\s\S]*?)```/g;
  let match: RegExpExecArray | null;
  while ((match = fenced.exec(body)) !== null) {
    if (match[1]?.trim()) blocks.push(match[1].trim());
  }
  const indented = body
    .split("\n")
    .filter((line) => /^( {4}|\t)\S/.test(line))
    .map((line) => line.replace(/^( {4}|\t)/, ""))
    .join("\n")
    .trim();
  if (indented.length > 0) blocks.push(indented);
  return blocks;
};

export const mentionsError = (body: string): boolean =>
  hasPhrase(body, [
    "error",
    "exception",
    "traceback",
    "stack trace",
    "stacktrace",
    "panic",
    "crash",
    "failed",
    "failure",
    "errno",
    "timeout"
  ]);

export const hasLogDetails = (body: string): boolean =>
  codeBlocks(body).length > 0 ||
  /(^|\n)\s*(at\s+\S+|error:|traceback|exception:|panic:)/i.test(body);

export const ERROR_WORDS = [
  "error",
  "exception",
  "traceback",
  "panic",
  "failed",
  "failure",
  "timeout",
  "econn",
  "enoent",
  "segmentation"
] as const;

export const errorSignatures = (body: string): string[] => {
  const signatures = new Set<string>();
  const lines = [
    ...body.split("\n"),
    ...codeBlocks(body).flatMap((block) => block.split("\n"))
  ];

  for (const line of lines) {
    const normalized = normalizeWhitespace(line).toLowerCase();
    if (normalized.length < 16) continue;
    const marker = ERROR_WORDS.map((word) => normalized.indexOf(word)).find(
      (index) => index >= 0
    );
    if (marker === undefined) continue;
    // Start at the error word so two reports with different prose before the
    // same exception still share one concrete signature.
    const signature = normalized
      .slice(marker)
      .replace(/0x[0-9a-f]+/g, "0x…")
      .replace(/\b\d{4}-\d{2}-\d{2}[t ][0-9:.+-]+z?\b/g, "<timestamp>")
      .replace(/\b\d+\b/g, "<n>")
      .slice(0, 180);
    if (signature.length < 16) continue;
    signatures.add(signature);
    if (signatures.size >= 8) break;
  }

  return [...signatures];
};

export interface BodyReferences {
  numbers: number[];
  urls: string[];
}

export const extractReferences = (body: string): BodyReferences => {
  const numbers = new Set<number>();
  for (const match of body.matchAll(/(?:^|[^\w])#(\d{1,7})\b/g)) {
    const value = Number.parseInt(match[1] ?? "", 10);
    if (Number.isFinite(value) && value > 0) numbers.add(value);
  }
  for (const match of body.matchAll(
    /https?:\/\/github\.com\/[^/\s]+\/[^/\s]+\/(?:issues|pull)\/(\d{1,7})/gi
  )) {
    const value = Number.parseInt(match[1] ?? "", 10);
    if (Number.isFinite(value) && value > 0) numbers.add(value);
  }
  return {
    numbers: [...numbers],
    urls: [...body.matchAll(/https?:\/\/[^\s)>]+/gi)].map((match) => match[0])
  };
};

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "this",
  "that",
  "from",
  "have",
  "has",
  "are",
  "was",
  "were",
  "not",
  "but",
  "you",
  "your",
  "our",
  "can",
  "could",
  "should",
  "would",
  "when",
  "then",
  "than",
  "into",
  "using",
  "use",
  "used",
  "about",
  "after",
  "before",
  "also",
  "just",
  "only",
  "some",
  "any",
  "all",
  "will",
  "its",
  "it's",
  "was",
  "without",
  "there",
  "their",
  "them",
  "they",
  "what",
  "which",
  "while",
  "where",
  "issue",
  "issues",
  "pull",
  "request",
  "requests",
  "problem",
  "bug",
  "fix",
  "fixed",
  "fixes",
  "please",
  "thanks",
  "thank"
]);

export const tokenize = (value: string): Set<string> => {
  const tokens = cleanBody(value)
    .toLowerCase()
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]+`/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[^a-z0-9+#._-]+/g, " ")
    .split(/\s+/)
    .map((token) => token.replace(/^[._-]+|[._-]+$/g, ""))
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token));
  return new Set(tokens);
};

export const jaccard = (a: Set<string>, b: Set<string>): number => {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection += 1;
  }
  return intersection / (a.size + b.size - intersection);
};

export const sharedTokens = (
  a: Set<string>,
  b: Set<string>,
  limit = 6
): string[] => {
  const shared: string[] = [];
  for (const token of a) {
    if (b.has(token)) shared.push(token);
    if (shared.length >= limit) break;
  }
  return shared;
};

export const excerpt = (value: string, max = 140): string => {
  const clean = normalizeWhitespace(value);
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
};

export const stableHash = (value: string): string =>
  createHash("sha256").update(value).digest("hex").slice(0, 20);

export const daysBetween = (from: Date, to: Date): number =>
  Math.max(0, Math.floor((to.getTime() - from.getTime()) / DAY_MS));

export const daysSince = (value: Date, now: Date): number =>
  Math.max(0, Math.floor((now.getTime() - value.getTime()) / DAY_MS));
