import type {
  IntelligenceEvidenceDto,
  IssueType,
  QualityAssessmentDto,
  QualityFindingDto,
  QualityStatus
} from "./types.js";
import {
  bodyWordCount,
  cleanBody,
  errorSignatures,
  excerpt,
  extractReferences,
  hasLogDetails,
  hasNumberedSteps,
  hasPhrase,
  hasSection,
  isPlaceholderBody,
  mentionsError,
  stableHash
} from "./text.js";

export interface QualityInput {
  kind: "issue" | "pull";
  title: string;
  body: string | null;
  labels: string[];
  draft: boolean;
}

export interface FindingDecisionInput {
  key: string;
  value: "DISMISSED" | "NOT_APPLICABLE";
  evidenceSignature: string;
  note: string | null;
  createdAt: Date;
  actorName: string | null;
}

const SECURITY_LABELS = new Set([
  "security",
  "vulnerability",
  "cve",
  "security-advisory",
  "security advisory"
]);
const BUG_LABELS = new Set(["bug", "defect", "regression", "crash", "error"]);
const ENHANCEMENT_LABELS = new Set([
  "enhancement",
  "feature",
  "improvement",
  "proposal",
  "idea"
]);
const DOCS_LABELS = new Set(["documentation", "docs", "doc"]);
const QUESTION_LABELS = new Set(["question", "support"]);

const labelSet = (labels: string[]) =>
  new Set(labels.map((label) => label.trim().toLowerCase()));

const classifyIssue = (input: QualityInput): {
  type: IssueType;
  evidence: IntelligenceEvidenceDto[];
} => {
  const labels = labelSet(input.labels);
  const body = cleanBody(input.body);
  const lowerTitle = input.title.toLowerCase();

  const match = (set: Set<string>) => [...labels].find((label) => set.has(label));

  const security = match(SECURITY_LABELS);
  if (security) {
    return {
      type: "security",
      evidence: [
        { label: "Issue label", detail: `The issue carries the "${security}" label.`, source: "repository" }
      ]
    };
  }

  const bug = match(BUG_LABELS);
  if (bug) {
    return {
      type: "bug",
      evidence: [
        { label: "Issue label", detail: `The issue carries the "${bug}" label.`, source: "repository" }
      ]
    };
  }

  const docs = match(DOCS_LABELS);
  if (docs) {
    return {
      type: "documentation",
      evidence: [
        { label: "Issue label", detail: `The issue carries the "${docs}" label.`, source: "repository" }
      ]
    };
  }

  const enhancement = match(ENHANCEMENT_LABELS);
  if (enhancement) {
    return {
      type: "enhancement",
      evidence: [
        {
          label: "Issue label",
          detail: `The issue carries the "${enhancement}" label.`,
          source: "repository"
        }
      ]
    };
  }

  const question = match(QUESTION_LABELS);
  if (question) {
    return {
      type: "question",
      evidence: [
        {
          label: "Issue label",
          detail: `The issue carries the "${question}" label.`,
          source: "repository"
        }
      ]
    };
  }

  if (
    hasSection(body, ["expected behavior", "actual behavior", "steps to reproduce"]) ||
    hasPhrase(body, ["steps to reproduce", "to reproduce", "actual behavior"])
  ) {
    return {
      type: "bug",
      evidence: [
        {
          label: "Description structure",
          detail:
            "The description uses bug-report structure such as expected/actual behavior or reproduction steps.",
          source: "issue"
        }
      ]
    };
  }

  if (
    hasPhrase(body, ["feature request", "proposed solution", "would be useful", "it would be"]) ||
    /^(add|support|allow|introduce)\b/i.test(lowerTitle)
  ) {
    return {
      type: "enhancement",
      evidence: [
        {
          label: "Title or description",
          detail: "The issue reads as a feature or enhancement request.",
          source: "issue"
        }
      ]
    };
  }

  if (lowerTitle.endsWith("?") || hasPhrase(body, ["how do i", "how can i", "is it possible"])) {
    return {
      type: "question",
      evidence: [
        {
          label: "Title or description",
          detail: "The issue is phrased as a question.",
          source: "issue"
        }
      ]
    };
  }

  return {
    type: "unknown",
    evidence: [
      {
        label: "Classification",
        detail:
          "No bug, enhancement, documentation, or question label or strong structural signal was present. The assessment is limited to general context.",
        source: "derived"
      }
    ]
  };
};

const evidence = (
  label: string,
  detail: string,
  source: IntelligenceEvidenceDto["source"]
): IntelligenceEvidenceDto => ({ label, detail, source });

const signatureFor = (code: string, input: QualityInput, base: string): string =>
  stableHash(
    [
      code,
      base,
      input.kind,
      input.title.trim().toLowerCase(),
      cleanBody(input.body).toLowerCase(),
      [...input.labels].map((label) => label.toLowerCase()).sort().join(","),
      input.draft ? "draft" : "ready"
    ].join("|")
  );

const finding = (
  input: QualityInput,
  base: string,
  detail: {
    code: string;
    title: string;
    summary: string;
    whyItMatters: string;
    suggestedAction: string;
    evidence: IntelligenceEvidenceDto[];
    confidence: QualityFindingDto["confidence"];
    certainty: QualityFindingDto["certainty"];
  }
): QualityFindingDto => ({
  code: detail.code,
  title: detail.title,
  summary: detail.summary,
  whyItMatters: detail.whyItMatters,
  suggestedAction: detail.suggestedAction,
  evidence: detail.evidence,
  confidence: detail.confidence,
  certainty: detail.certainty,
  status: "open",
  reconsidered: false,
  evidenceSignature: signatureFor(detail.code, input, base),
  canFeedback: true
});

const issueFindings = (
  input: QualityInput,
  type: IssueType,
  base: string
): QualityFindingDto[] => {
  const body = cleanBody(input.body);
  const words = bodyWordCount(input.body);
  const findings: QualityFindingDto[] = [];

  if (body.length === 0 || isPlaceholderBody(input.body) || words < 8) {
    findings.push(
      finding(input, base, {
        code: "missing_description",
        title: "The description is too thin to assess",
        summary:
          "The issue has little or no descriptive content beyond its title.",
        whyItMatters:
          "A maintainer cannot confirm the problem, scope, or expected outcome from the title alone.",
        suggestedAction:
          "Ask for a short problem statement, the affected behaviour, and any relevant context.",
        evidence: [
          evidence(
            "Description length",
            body.length === 0
              ? "The stored description is empty."
              : `The stored description contains ${words} ${words === 1 ? "word" : "words"}.`,
            "issue"
          )
        ],
        confidence: "high",
        certainty: "observed"
      })
    );
    return findings;
  }

  if (type === "bug") {
    const reproduction =
      hasSection(body, [
        "steps to reproduce",
        "reproduction",
        "repro steps",
        "how to reproduce",
        "minimal reproduction"
      ]) ||
      hasPhrase(body, [
        "steps to reproduce",
        "to reproduce",
        "minimal reproduction",
        "reproduce the issue",
        "reproducible with"
      ]) ||
      hasNumberedSteps(body);

    if (!reproduction) {
      findings.push(
        finding(input, base, {
          code: "missing_reproduction_steps",
          title: "No reproduction steps described",
          summary:
            "The issue describes a problem that reads as a bug but does not describe how to reproduce it.",
          whyItMatters:
            "Maintainers may be unable to confirm or investigate the report without a way to reproduce it.",
          suggestedAction:
            "Ask for a minimal reproduction: steps, a command, or a small example.",
          evidence: [
            evidence(
              "Description scan",
              "No reproduction heading, numbered steps, or 'to reproduce' phrase was found.",
              "derived"
            ),
            evidence("Issue classification", "The issue is classified as a bug.", "derived")
          ],
          confidence: "high",
          certainty: "deterministic"
        })
      );
    }

    const expected =
      hasSection(body, ["expected behavior", "expected result", "expected outcome"]) ||
      hasPhrase(body, ["expected behavior", "expected result", "should happen", "should work"]);
    if (!expected) {
      findings.push(
        finding(input, base, {
          code: "missing_expected_behavior",
          title: "Expected behaviour is not described",
          summary: "The report does not say what should have happened.",
          whyItMatters:
            "Without the expected result, a maintainer cannot tell whether the observed behaviour is a defect.",
          suggestedAction:
            "Ask the reporter what they expected to happen and why.",
          evidence: [
            evidence(
              "Description scan",
              "No expected-behaviour heading or phrase was found.",
              "derived"
            )
          ],
          confidence: "moderate",
          certainty: "deterministic"
        })
      );
    }

    const actual =
      hasSection(body, ["actual behavior", "actual result", "what happened"]) ||
      hasPhrase(body, ["actual behavior", "actual result", "happens instead", "what happened"]);
    if (!actual) {
      findings.push(
        finding(input, base, {
          code: "missing_actual_behavior",
          title: "Observed behaviour is not described",
          summary: "The report does not clearly state what happened instead.",
          whyItMatters:
            "The maintainer may not be able to distinguish the symptoms from the expected outcome.",
          suggestedAction: "Ask for the observed result, including any error text.",
          evidence: [
            evidence(
              "Description scan",
              "No actual-behaviour heading or phrase was found.",
              "derived"
            )
          ],
          confidence: "moderate",
          certainty: "deterministic"
        })
      );
    }

    const environment =
      hasSection(body, ["environment", "versions", "version", "system information"]) ||
      hasPhrase(body, [
        "node ",
        "node.js",
        "python",
        "browser",
        "os:",
        "operating system",
        "docker",
        "version",
        "commit"
      ]);
    if (!environment) {
      findings.push(
        finding(input, base, {
          code: "missing_environment",
          title: "Environment or version is not described",
          summary:
            "The report does not name the runtime, package version, or platform involved.",
          whyItMatters:
            "Some defects only occur on a specific version or platform; missing context can delay triage.",
          suggestedAction:
            "Ask for the Backtrack version, runtime, and platform where the issue occurs.",
          evidence: [
            evidence(
              "Description scan",
              "No environment, version, runtime, or platform detail was found.",
              "derived"
            )
          ],
          confidence: "low",
          certainty: "inference"
        })
      );
    }

    if (mentionsError(body) && !hasLogDetails(body)) {
      findings.push(
        finding(input, base, {
          code: "missing_error_details",
          title: "Error text is referenced but not included",
          summary:
            "The description mentions an error or failure but does not include the message or a log excerpt.",
          whyItMatters:
            "The exact error often determines the cause and the next diagnostic step.",
          suggestedAction:
            "Ask for the complete error message or a short log excerpt, with secrets removed.",
          evidence: [
            evidence(
              "Description scan",
              "Error language was found, but no code block or log-shaped lines were stored.",
              "derived"
            ),
            ...errorSignatures(body)
              .slice(0, 1)
              .map((signature) =>
                evidence("Error-like line", excerpt(signature, 120), "issue")
              )
          ],
          confidence: "moderate",
          certainty: "deterministic"
        })
      );
    }
  }

  if (type === "enhancement") {
    const motivation = hasPhrase(body, [
      "why",
      "motivation",
      "problem",
      "use case",
      "currently",
      "because",
      "context"
    ]);
    if (!motivation) {
      findings.push(
        finding(input, base, {
          code: "missing_motivation",
          title: "Motivation is not described",
          summary:
            "The request does not explain the problem or use case behind the proposal.",
          whyItMatters:
            "Without the underlying need, a maintainer cannot judge whether the proposal is in scope or whether a simpler change would help.",
          suggestedAction:
            "Ask what problem the change solves and who encounters it.",
          evidence: [
            evidence(
              "Description scan",
              "No motivation, problem, use-case, or current-limitation language was found.",
              "derived"
            )
          ],
          confidence: "moderate",
          certainty: "deterministic"
        })
      );
    }

    const desired = hasPhrase(body, [
      "should",
      "proposed",
      "solution",
      "instead",
      "add",
      "support",
      "allow",
      "expected",
      "would like"
    ]);
    if (!desired) {
      findings.push(
        finding(input, base, {
          code: "missing_desired_behavior",
          title: "Desired outcome is not described",
          summary:
            "The request does not say what the proposed behaviour should be.",
          whyItMatters:
            "A maintainer needs a concrete outcome to estimate scope and compare alternatives.",
          suggestedAction:
            "Ask for the expected behaviour or a small example of the desired result.",
          evidence: [
            evidence(
              "Description scan",
              "No proposed-behaviour, expected-result, or 'should' language was found.",
              "derived"
            )
          ],
          confidence: "moderate",
          certainty: "deterministic"
        })
      );
    }
  }

  return findings;
};

const pullFindings = (input: QualityInput, base: string): QualityFindingDto[] => {
  const body = cleanBody(input.body);
  const words = bodyWordCount(input.body);
  const findings: QualityFindingDto[] = [];

  if (body.length === 0 || isPlaceholderBody(input.body) || words < 8) {
    findings.push(
      finding(input, base, {
        code: "empty_description",
        title: "The pull request has no usable description",
        summary:
          "The pull request description is empty, a placeholder, or too short to explain the change.",
        whyItMatters:
          "A reviewer cannot understand what changed or why without reading the diff from scratch.",
        suggestedAction:
          "Ask for a short summary, the motivation, and how the change was verified.",
        evidence: [
          evidence(
            "Description length",
            body.length === 0
              ? "The stored description is empty."
              : `The stored description contains ${words} ${words === 1 ? "word" : "words"}.`,
            "pull_request"
          )
        ],
        confidence: "high",
        certainty: "observed"
      })
    );
    return findings;
  }

  const summary = hasSection(body, [
    "summary",
    "changes",
    "what changed",
    "what this does",
    "overview",
    "this pr"
  ]) || hasPhrase(body, ["this pr", "this change", "changes the", "adds ", "fixes "]);

  if (!summary && words < 140) {
    findings.push(
      finding(input, base, {
        code: "missing_change_summary",
        title: "The change is not summarised",
        summary:
          "The description does not explain what changed in the pull request.",
        whyItMatters:
          "Reviewers need a starting point before reading the diff, especially for multi-file changes.",
        suggestedAction:
          "Ask for a short summary of the changed behaviour and the files or areas affected.",
        evidence: [
          evidence(
            "Description scan",
            "No summary, change-list, or 'this PR changes' language was found.",
            "derived"
          )
        ],
        confidence: "moderate",
        certainty: "deterministic"
      })
    );
  }

  const motivation = hasPhrase(body, [
    "why",
    "motivation",
    "context",
    "problem",
    "because",
    "fixes",
    "closes",
    "resolves",
    "addresses"
  ]);
  if (!motivation && words < 180) {
    findings.push(
      finding(input, base, {
        code: "missing_motivation",
        title: "Motivation is not described",
        summary:
          "The description does not explain why the change is needed.",
        whyItMatters:
          "Without the motivation, a reviewer cannot judge whether the change solves the right problem.",
        suggestedAction:
          "Ask for the linked issue or a short explanation of the problem the change addresses.",
        evidence: [
          evidence(
            "Description scan",
            "No motivation, problem, fix, close, resolve, or context language was found.",
            "derived"
          )
        ],
        confidence: "moderate",
        certainty: "deterministic"
      })
    );
  }

  const testing = hasSection(body, [
    "testing",
    "tests",
    "test plan",
    "how to test",
    "verification",
    "how tested"
  ]) || hasPhrase(body, [
    "tested",
    "test plan",
    "how to test",
    "unit test",
    "integration test",
    "manual test",
    "verification",
    "verified",
    "ran the tests"
  ]);
  if (!testing) {
    findings.push(
      finding(input, base, {
        code: "missing_testing_information",
        title: "Testing information is not described",
        summary:
          "The description does not say how the change was tested or how a reviewer can verify it.",
        whyItMatters:
          "The reviewer has to infer verification from the code instead of checking a stated test path. This is a context gap, not a claim that no tests exist.",
        suggestedAction:
          "Ask for the test command, manual verification steps, or a note that the change is documentation-only.",
        evidence: [
          evidence(
            "Description scan",
            "No testing, verification, test-plan, or 'how to test' language was found.",
            "derived"
          )
        ],
        confidence: "moderate",
        certainty: "deterministic"
      })
    );
  }

  const labels = labelSet(input.labels);
  const breakingMarked =
    /!:\s*/.test(input.title) ||
    labels.has("breaking change") ||
    labels.has("semver:major") ||
    hasPhrase(body, ["breaking change", "breaking changes"]);
  const breakingExplained =
    hasSection(body, ["breaking change", "breaking changes", "migration", "upgrade notes"]) ||
    (hasPhrase(body, ["breaking change", "breaking changes"]) && words >= 40);
  if (breakingMarked && !breakingExplained) {
    findings.push(
      finding(input, base, {
        code: "undocumented_breaking_change",
        title: "Breaking change is not explained",
        summary:
          "The pull request marks or implies a breaking change but does not describe its impact or migration path.",
        whyItMatters:
          "Maintainers and downstream users need to know what will break before the change is merged.",
        suggestedAction:
          "Ask for the affected API or behaviour, the migration path, and a release note.",
        evidence: [
          evidence(
            "Breaking-change signal",
            labels.has("breaking change") || labels.has("semver:major")
              ? "A breaking-change label or major-version signal is present."
              : "The title or description contains a breaking-change marker.",
            "derived"
          )
        ],
        confidence: "high",
        certainty: "deterministic"
      })
    );
  }

  const references = extractReferences(body);
  const fixLanguage = hasPhrase(body, [
    "fix",
    "fixes",
    "fixed",
    "close",
    "closes",
    "resolve",
    "resolves",
    "bug"
  ]);
  if (fixLanguage && references.numbers.length === 0 && references.urls.length === 0) {
    findings.push(
      finding(input, base, {
        code: "missing_linked_issue",
        title: "No linked issue is referenced",
        summary:
          "The description says the change fixes or addresses a problem but does not reference an issue.",
        whyItMatters:
          "A link makes the review and release history easier to follow. This is a low-confidence context gap, not evidence that the change is wrong.",
        suggestedAction:
          "Ask for the issue number or confirm that the change intentionally has no issue.",
        evidence: [
          evidence(
            "Description scan",
            "Fix/resolve/close language was found, but no #number or GitHub issue URL was present.",
            "derived"
          )
        ],
        confidence: "low",
        certainty: "inference"
      })
    );
  }

  return findings;
};

const statusFor = (findings: QualityFindingDto[]): QualityStatus => {
  const open = findings.filter((entry) => entry.status === "open");
  if (open.some((entry) =>
    ["missing_description", "empty_description"].includes(entry.code)
  )) {
    return "insufficient_information";
  }
  if (
    open.some((entry) =>
      ["missing_reproduction_steps", "undocumented_breaking_change"].includes(entry.code)
    ) ||
    open.length >= 3
  ) {
    return "needs_clarification";
  }
  if (open.length > 0) return "missing_context";
  return "ready_for_review";
};

const summaryFor = (status: QualityStatus, draft: boolean): string => {
  if (draft) {
    return "Draft pull request. The assessment describes available context; readiness is the author's decision.";
  }
  switch (status) {
    case "ready_for_review":
      return "No obvious missing context was found in the stored description and metadata.";
    case "missing_context":
      return "Some context that would make a decision easier is not described.";
    case "needs_clarification":
      return "Information that directly affects review or investigation is missing.";
    case "insufficient_information":
      return "The description is too thin to assess safely. More context would help.";
    case "unknown":
      return "The available description could not be assessed confidently.";
  }
};

export const assessQuality = (
  input: QualityInput,
  decisions: FindingDecisionInput[] = []
): QualityAssessmentDto => {
  const base = stableHash(
    [input.kind, input.title, cleanBody(input.body), input.labels.join(","), input.draft].join(
      "|"
    )
  );
  const classification = input.kind === "issue"
    ? classifyIssue(input)
    : { type: "unknown" as const, evidence: [] };
  const findings = input.kind === "issue"
    ? issueFindings(input, classification.type, base)
    : pullFindings(input, base);

  const latest = new Map<string, FindingDecisionInput>();
  for (const decision of decisions.sort(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime()
  )) {
    latest.set(decision.key, decision);
  }

  let dismissedCount = 0;
  for (const entry of findings) {
    const decision = latest.get(entry.code);
    if (!decision) continue;

    if (decision.evidenceSignature === entry.evidenceSignature) {
      entry.status = decision.value === "DISMISSED" ? "dismissed" : "not_applicable";
      dismissedCount += 1;
    } else {
      entry.reconsidered = true;
      entry.evidence = [
        ...entry.evidence,
        {
          label: "Decision reconsidered",
          detail: `A previous ${decision.value.toLowerCase().replace("_", " ")} decision no longer matches the current evidence${
            decision.actorName ? ` (recorded by ${decision.actorName})` : ""
          }.`,
          source: "decision"
        }
      ];
    }
  }

  const status = statusFor(findings);

  return {
    status,
    summary: summaryFor(status, input.draft),
    issueType: classification.type,
    isDraft: input.draft,
    typeEvidence: classification.evidence,
    findings,
    dismissedCount,
    limitations: [
      "The assessment reads the stored title, description, labels, and metadata only. It does not inspect the code diff, CI results, repository templates, or external links.",
      "A missing-context finding is not a judgment of the contributor or the code. It names information that could make a decision easier.",
      "Text rules are deterministic heuristics. Moderate and low-confidence findings may be wrong; every finding is inspectable and dismissible."
    ]
  };
};
