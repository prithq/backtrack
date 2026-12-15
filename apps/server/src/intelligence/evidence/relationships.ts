import type { RelationshipDto, RelationshipType } from "./types.js";
import {
  codeBlocks,
  errorSignatures,
  excerpt,
  extractReferences,
  hasPhrase,
  jaccard,
  normalizeWhitespace,
  sharedTokens,
  stableHash,
  tokenize
} from "./text.js";

export interface RelationshipResource {
  id: string;
  kind: "issue" | "pull";
  number: number;
  title: string;
  body: string | null;
  state: string;
  htmlUrl: string;
  repository: { id: string; name: string; fullName: string };
  labels: string[];
  updatedAt: Date;
}

export interface RelationshipDecisionInput {
  key: string;
  value: "DISMISSED" | "NOT_APPLICABLE" | "CONFIRMED_DUPLICATE" | "RELATED";
  evidenceSignature: string;
  note: string | null;
  createdAt: Date;
}

const GENERIC_LABELS = new Set([
  "bug",
  "defect",
  "enhancement",
  "feature",
  "improvement",
  "question",
  "documentation",
  "docs",
  "help wanted",
  "good first issue",
  "needs triage",
  "needs-triage",
  "stale",
  "duplicate"
]);

const labelSet = (labels: string[]) =>
  new Set(labels.map((label) => label.trim().toLowerCase()).filter((label) => !GENERIC_LABELS.has(label)));

const shared = <T>(a: Set<T>, b: Set<T>): T[] => [...a].filter((value) => b.has(value));

const exactTitle = (a: string, b: string): boolean =>
  normalizeWhitespace(a).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() ===
  normalizeWhitespace(b).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const sharedCodeBlocks = (a: string, b: string): string[] => {
  const aBlocks = new Set(
    codeBlocks(a)
      .map((block) => normalizeWhitespace(block).toLowerCase())
      .filter((block) => block.length >= 12)
  );
  const bBlocks = codeBlocks(b);
  return bBlocks.filter((block) => {
    const normalized = normalizeWhitespace(block).toLowerCase();
    return normalized.length >= 12 && aBlocks.has(normalized);
  });
};

const relationshipType = (input: {
  subject: RelationshipResource;
  candidate: RelationshipResource;
  referenced: boolean;
  exact: boolean;
  sharedErrors: string[];
  titleSimilarity: number;
  bodySimilarity: number;
  fixLanguage: boolean;
}): RelationshipType => {
  if (
    input.subject.kind === "pull" &&
    input.candidate.kind === "issue" &&
    input.referenced &&
    input.fixLanguage
  ) {
    return "possible_resolution";
  }
  if (input.sharedErrors.length > 0 && !input.exact) {
    return "same_underlying_bug";
  }
  if (input.exact) {
    return "potential_duplicate";
  }
  if (input.referenced) {
    return "related";
  }
  if (input.candidate.kind === "pull" || input.subject.kind === "pull") {
    return "follow_up";
  }
  return "related";
};

const summaryFor = (
  type: RelationshipType,
  evidenceLabels: string[],
  confidence: RelationshipDto["confidence"]
): string => {
  const uncertain = confidence === "low" ? "This is a weak signal and may be unrelated. " : "";
  switch (type) {
    case "potential_duplicate":
      return `${uncertain}The titles and descriptions overlap enough to check for duplication.`;
    case "same_underlying_bug":
      return `${uncertain}Both conversations contain the same error signature. They may describe one underlying bug.`;
    case "related":
      return `${uncertain}The conversations share evidence: ${evidenceLabels.join(", ")}.`;
    case "possible_resolution":
      return `${uncertain}This pull request references the issue and uses resolution language.`;
    case "follow_up":
      return `${uncertain}The conversations appear related, but the evidence does not establish duplication.`;
  }
};

export const rankRelationships = (
  subject: RelationshipResource,
  candidates: RelationshipResource[],
  decisions: RelationshipDecisionInput[] = []
): RelationshipDto[] => {
  const latest = new Map<string, RelationshipDecisionInput>();
  for (const decision of decisions.sort(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime()
  )) {
    latest.set(decision.key, decision);
  }

  const subjectTitle = tokenize(subject.title);
  const subjectBody = tokenize(subject.body ?? "");
  const subjectErrors = new Set(errorSignatures(subject.body ?? ""));
  const subjectLabels = labelSet(subject.labels);
  const subjectReferences = extractReferences(subject.body ?? "");
  const fixLanguage = hasPhrase(subject.body ?? "", [
    "fix",
    "fixes",
    "fixed",
    "close",
    "closes",
    "resolve",
    "resolves",
    "addresses"
  ]);

  const results: RelationshipDto[] = [];

  for (const candidate of candidates) {
    if (candidate.id === subject.id) continue;
    if (candidate.repository.id !== subject.repository.id) continue;

    const candidateTitle = tokenize(candidate.title);
    const candidateBody = tokenize(candidate.body ?? "");
    const candidateErrors = new Set(errorSignatures(candidate.body ?? ""));
    const candidateLabels = labelSet(candidate.labels);
    const candidateReferences = extractReferences(candidate.body ?? "");

    const exact = exactTitle(subject.title, candidate.title);
    const titleSimilarity = jaccard(subjectTitle, candidateTitle);
    const bodySimilarity = jaccard(subjectBody, candidateBody);
    const commonErrors = shared(subjectErrors, candidateErrors);
    const commonLabels = shared(subjectLabels, candidateLabels);
    const referenced =
      subjectReferences.numbers.includes(candidate.number) ||
      candidateReferences.numbers.includes(subject.number);
    const similarCode = sharedCodeBlocks(subject.body ?? "", candidate.body ?? "");

    const eligible =
      exact ||
      commonErrors.length > 0 ||
      referenced ||
      titleSimilarity >= 0.5 ||
      bodySimilarity >= 0.55 ||
      (commonLabels.length > 0 && bodySimilarity >= 0.3) ||
      similarCode.length > 0;
    if (!eligible) continue;

    const evidence: RelationshipDto["evidence"] = [];
    let score = 0;

    if (exact) {
      score += 4;
      evidence.push({
        label: "Exact title match",
        detail: `Both conversations are titled "${excerpt(subject.title, 100)}".`,
        source: "derived"
      });
    } else if (titleSimilarity >= 0.35) {
      score += titleSimilarity >= 0.65 ? 2 : 1;
      const terms = sharedTokens(subjectTitle, candidateTitle);
      evidence.push({
        label: "Similar titles",
        detail: `The titles share distinctive terms: ${terms.join(", ")}.`,
        source: "derived"
      });
    }

    if (commonErrors.length > 0) {
      score += 3;
      evidence.push({
        label: "Shared error signature",
        detail: `Both contain: "${excerpt(commonErrors[0]!, 120)}".`,
        source: "derived"
      });
    }

    if (bodySimilarity >= 0.35) {
      score += bodySimilarity >= 0.6 ? 2 : 1;
      const terms = sharedTokens(subjectBody, candidateBody);
      evidence.push({
        label: "Overlapping descriptions",
        detail:
          terms.length > 0
            ? `The descriptions share distinctive terms: ${terms.join(", ")}.`
            : "The descriptions use a large amount of the same language.",
        source: "derived"
      });
    }

    if (referenced) {
      score += 2;
      evidence.push({
        label: "Explicit reference",
        detail: `One description references the other conversation (#${candidate.number}).`,
        source: "derived"
      });
    }

    if (commonLabels.length > 0) {
      score += 1;
      evidence.push({
        label: "Shared labels",
        detail: `Both carry: ${commonLabels.slice(0, 4).join(", ")}.`,
        source: "repository"
      });
    }

    if (similarCode.length > 0) {
      score += 2;
      evidence.push({
        label: "Similar reproduction detail",
        detail: `Both contain the same command or code excerpt: "${excerpt(similarCode[0]!, 100)}".`,
        source: "derived"
      });
    }

    const type = relationshipType({
      subject,
      candidate,
      referenced,
      exact,
      sharedErrors: commonErrors,
      titleSimilarity,
      bodySimilarity,
      fixLanguage
    });

    const confidence: RelationshipDto["confidence"] =
      exact || (commonErrors.length > 0 && titleSimilarity >= 0.3) || score >= 6
        ? "high"
        : score >= 4
          ? "moderate"
          : "low";

    const signature = stableHash(
      [
        subject.id,
        candidate.id,
        subject.updatedAt.toISOString(),
        candidate.updatedAt.toISOString(),
        normalizeWhitespace(subject.body ?? "").toLowerCase(),
        normalizeWhitespace(candidate.body ?? "").toLowerCase(),
        subject.labels.join(","),
        candidate.labels.join(",")
      ].join("|")
    );

    const key = `relationship:${candidate.id}`;
    const decision = latest.get(key);
    let status: RelationshipDto["status"] = "suggested";
    let reconsidered = false;

    if (decision) {
      if (decision.value === "CONFIRMED_DUPLICATE") {
        status = "confirmed_duplicate";
      } else if (decision.value === "RELATED") {
        status = "related";
      } else if (decision.evidenceSignature === signature) {
        status = "dismissed";
      } else {
        reconsidered = true;
      }
    }

    if (status === "dismissed") continue;

    const evidenceLabels = evidence.map((entry) => entry.label.toLowerCase());
    results.push({
      key,
      type,
      candidate: {
        id: candidate.id,
        kind: candidate.kind,
        number: candidate.number,
        title: candidate.title,
        state: candidate.state,
        htmlUrl: candidate.htmlUrl,
        repository: candidate.repository
      },
      summary: summaryFor(type, evidenceLabels, confidence),
      evidence,
      confidence,
      certainty: confidence === "low" ? "inference" : "deterministic",
      status,
      reconsidered,
      evidenceSignature: signature,
      canFeedback: true
    });
  }

  return results
    .sort(
      (a, b) =>
        (b.confidence === "high" ? 3 : b.confidence === "moderate" ? 2 : 1) -
          (a.confidence === "high" ? 3 : a.confidence === "moderate" ? 2 : 1) ||
        a.candidate.number - b.candidate.number
    )
    .slice(0, 3);
};
