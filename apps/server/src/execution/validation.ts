/**
 * Pure approval binding checks. Database scope and fresh re-evaluation are
 * handled separately; this module only answers whether an approval window and
 * its fingerprints still match.
 */

export const APPROVAL_TTL_MINUTES = 15;
export const MAX_RECOMMENDATION_AGE_MINUTES = 60;

export interface ApprovalBindingInput {
  approvedAt: Date | null;
  expiresAt: Date | null;
  now: Date;
  expectedActionFingerprint: string | null;
  actualActionFingerprint: string;
  expectedEvidenceSignature: string | null;
  actualEvidenceSignature: string;
  expectedPolicyRevisionId: string | null;
  activePolicyRevisionId: string;
}

export interface ApprovalBindingResult {
  valid: boolean;
  reasons: string[];
}

export const validateApprovalBinding = (
  input: ApprovalBindingInput
): ApprovalBindingResult => {
  const reasons: string[] = [];

  if (!input.approvedAt || !input.expiresAt) {
    reasons.push("The approval has no recorded approval window.");
  } else {
    if (input.approvedAt.getTime() > input.now.getTime()) {
      reasons.push("The approval timestamp is in the future.");
    }
    if (input.expiresAt.getTime() <= input.now.getTime()) {
      reasons.push("The approval has expired.");
    }
  }

  if (!input.expectedActionFingerprint) {
    reasons.push("The approval is not bound to an action fingerprint.");
  } else if (input.expectedActionFingerprint !== input.actualActionFingerprint) {
    reasons.push("The action parameters or target changed after approval.");
  }

  if (!input.expectedEvidenceSignature) {
    reasons.push("The approval is not bound to an evidence signature.");
  } else if (input.expectedEvidenceSignature !== input.actualEvidenceSignature) {
    reasons.push("The supporting evidence changed after approval.");
  }

  if (!input.expectedPolicyRevisionId) {
    reasons.push("The approval is not bound to a policy revision.");
  } else if (input.expectedPolicyRevisionId !== input.activePolicyRevisionId) {
    reasons.push("The active policy revision changed after approval.");
  }

  return { valid: reasons.length === 0, reasons };
};

export const recommendationIsFresh = (
  evaluatedAt: Date,
  now: Date,
  maxAgeMinutes = MAX_RECOMMENDATION_AGE_MINUTES
): boolean =>
  now.getTime() - evaluatedAt.getTime() <= maxAgeMinutes * 60_000 &&
  evaluatedAt.getTime() <= now.getTime();
