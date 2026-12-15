import type {
  ContributorContextDto,
  EvidenceEvent,
  ReviewContextDto
} from "./types.js";
import { daysBetween } from "./text.js";

export interface ContributorHistory {
  author: { id: string; login: string; accountType: string } | null;
  currentIssueId: string;
  earliestIssueId: string | null;
  contributionCount: number | null;
  state: string;
}

const firstResponseEvent = (
  events: EvidenceEvent[],
  authorId: string | null,
  createdAt: Date
): EvidenceEvent | null => {
  if (authorId === null) return null;
  return (
    [...events]
      .filter(
        (event) =>
          event.at >= createdAt &&
          event.actorId !== null &&
          event.actorId !== authorId
      )
      .sort((a, b) => a.at.getTime() - b.at.getTime())[0] ?? null
  );
};

export const buildContributorContext = (
  history: ContributorHistory,
  events: EvidenceEvent[],
  createdAt: Date
): ContributorContextDto => {
  const author = history.author;
  if (!author) {
    return {
      author: null,
      isFirstTimeContributor: null,
      priorContributions: null,
      firstResponseDays: null,
      awaitingFirstResponse: null,
      evidence: [
        {
          label: "Author identity",
          detail: "The stored conversation has no author identity.",
          source: "issue"
        }
      ],
      limitations: [
        "Author history cannot be evaluated when the GitHub actor is missing or deleted."
      ]
    };
  }

  const isFirstTime =
    history.earliestIssueId !== null &&
    history.earliestIssueId === history.currentIssueId;
  const priorContributions =
    history.contributionCount === null
      ? null
      : Math.max(0, history.contributionCount - 1);
  const firstResponse = firstResponseEvent(events, author.id, createdAt);
  const firstResponseDays = firstResponse
    ? daysBetween(createdAt, firstResponse.at)
    : null;
  const awaitingFirstResponse =
    isFirstTime && history.state === "OPEN" && firstResponse === null;

  const evidence: ContributorContextDto["evidence"] = [
    {
      label: "Project contribution history",
      detail: isFirstTime
        ? `This is @${author.login}'s first stored issue or pull request in this repository.`
        : `@${author.login} has ${priorContributions ?? "an unknown number of"} prior stored issue${priorContributions === 1 ? "" : "s"} or pull request${priorContributions === 1 ? "" : "s"} in this repository.`,
      source: "repository"
    }
  ];

  if (firstResponse) {
    evidence.push({
      label: "First response",
      detail: `The first response from another participant arrived ${firstResponseDays} ${firstResponseDays === 1 ? "day" : "days"} after opening.`,
      source: firstResponse.kind === "review" ? "review" : "comment"
    });
  } else {
    evidence.push({
      label: "First response",
      detail: "No response from another participant is stored.",
      source: "derived"
    });
  }

  if (awaitingFirstResponse) {
    evidence.push({
      label: "First contribution waiting",
      detail:
        "This is the author's first stored contribution in the repository and no response has been recorded.",
      source: "derived"
    });
  }

  return {
    author: { login: author.login, accountType: author.accountType },
    isFirstTimeContributor: isFirstTime,
    priorContributions,
    firstResponseDays,
    awaitingFirstResponse,
    evidence,
    limitations: [
      "First-contribution status uses stored issues and pull requests in this repository. It does not use GitHub account age or follower count.",
      "If synchronization is partial, earlier contributions may not be present."
    ]
  };
};

export const buildReviewContext = (
  requestedReviewers: string[],
  reviews: {
    state: string;
    submittedAt: Date | null;
    authorId: string | null;
    authorLogin: string | null;
    body: string | null;
  }[],
  authorId: string | null,
  createdAt: Date
): ReviewContextDto => {
  const submitted = reviews
    .filter((review) => review.submittedAt !== null)
    .sort((a, b) => (a.submittedAt?.getTime() ?? 0) - (b.submittedAt?.getTime() ?? 0));
  const human = submitted.filter((review) => review.authorId !== authorId);
  const first = human[0] ?? null;
  const firstReviewDays = first?.submittedAt
    ? daysBetween(createdAt, first.submittedAt)
    : null;

  const states = new Set(human.map((review) => review.state));
  const last = human.at(-1) ?? null;
  const reviewState: ReviewContextDto["reviewState"] =
    human.length === 0
      ? requestedReviewers.length > 0
        ? "pending"
        : "none"
      : states.has("APPROVED") && states.has("CHANGES_REQUESTED")
        ? "mixed"
        : last?.state === "APPROVED"
          ? "approved"
          : last?.state === "CHANGES_REQUESTED"
            ? "changes_requested"
            : last?.state === "COMMENTED"
              ? "commented"
              : "pending";

  const evidence: ReviewContextDto["evidence"] = [];
  if (requestedReviewers.length > 0) {
    evidence.push({
      label: "Requested reviewers",
      detail: requestedReviewers.map((login) => `@${login}`).join(", "),
      source: "pull_request"
    });
  }
  if (first) {
    evidence.push({
      label: "First review",
      detail: `The first review arrived ${firstReviewDays} ${firstReviewDays === 1 ? "day" : "days"} after opening.`,
      source: "review"
    });
    evidence.push({
      label: "Latest review state",
      detail: `${last?.state.toLowerCase().replaceAll("_", " ") ?? "unknown"}${last?.authorLogin ? ` by @${last.authorLogin}` : ""}.`,
      source: "review"
    });
  } else {
    evidence.push({
      label: "Review state",
      detail:
        requestedReviewers.length > 0
          ? "Review was requested, but no submitted review is stored."
          : "No review request or submitted review is stored.",
      source: "review"
    });
  }

  return {
    requestedReviewers,
    reviewState,
    reviewsCount: human.length,
    firstReviewDays,
    evidence
  };
};
